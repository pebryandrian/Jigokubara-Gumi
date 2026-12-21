-- ============================================================
-- 0053 - Profil mandiri & penanda pemberitahuan
--
-- 1. profiles.notifications_seen_at
--    Waktu terakhir anggota membuka/menandai pemberitahuan.
--    Dipakai untuk menghitung jumlah pemberitahuan yang belum
--    dibaca (keputusan atas order, crafting, setoran, bisnis).
--
-- 2. update_my_profile
--    Anggota aktif dapat mengubah nama IC dan username sendiri.
--    Username disimpan huruf kecil dan harus unik.
--
-- 3. mark_notifications_seen
--    Menandai semua pemberitahuan anggota sebagai sudah dibaca.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

alter table public.profiles
  add column if not exists notifications_seen_at timestamptz;

comment on column public.profiles.notifications_seen_at is
  'Waktu terakhir pemberitahuan milik anggota ditandai sudah dibaca.';

-- ------------------------------------------------------------
-- update_my_profile
-- ------------------------------------------------------------
create or replace function public.update_my_profile(
  p_ic_name text,
  p_username text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_ic_name text := btrim(coalesce(p_ic_name, ''));
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengubah profil.'
      using errcode = '42501';
  end if;

  if char_length(v_ic_name) < 3 or char_length(v_ic_name) > 60 then
    raise exception 'Nama IC harus 3 sampai 60 karakter.'
      using errcode = '22023';
  end if;

  if v_username !~ '^[a-z0-9._]{3,24}$' then
    raise exception 'Username hanya boleh berisi huruf, angka, titik, dan garis bawah (3-24 karakter).'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.profiles p
    where lower(p.username) = v_username
      and p.id <> v_actor
  ) then
    raise exception 'Username sudah dipakai anggota lain.'
      using errcode = '23505';
  end if;

  select to_jsonb(p) into v_before
  from public.profiles p
  where p.id = v_actor
  for update;

  if v_before is null then
    raise exception 'Profil tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  update public.profiles
  set ic_name = v_ic_name,
      username = v_username
  where id = v_actor;

  select to_jsonb(p) into v_after
  from public.profiles p
  where p.id = v_actor;

  -- Samakan metadata Auth bila kolomnya dapat ditulis; kegagalan di sini
  -- tidak membatalkan perubahan profil karena sumber utama adalah tabel profiles.
  begin
    update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object('ic_name', v_ic_name, 'username', v_username)
    where id = v_actor;
  exception
    when others then
      null;
  end;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'profile.update', 'profiles', v_actor, v_before, v_after);
end;
$$;

revoke all on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;

-- ------------------------------------------------------------
-- mark_notifications_seen
-- ------------------------------------------------------------
create or replace function public.mark_notifications_seen()
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := now();
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat menandai pemberitahuan.'
      using errcode = '42501';
  end if;

  update public.profiles
  set notifications_seen_at = v_now
  where id = v_actor;

  return v_now;
end;
$$;

revoke all on function public.mark_notifications_seen() from public, anon;
grant execute on function public.mark_notifications_seen() to authenticated;

notify pgrst, 'reload schema';
