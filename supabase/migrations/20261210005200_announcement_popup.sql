-- ============================================================
-- 0052 - Popup pengumuman saat anggota membuka web
--
-- Keputusan pengguna: pengumuman tertentu muncul sebagai popup
-- ketika anggota memasuki aplikasi.
--
-- Kolom baru
--   announcements.is_popup
--     Bila true, pengumuman tampil sebagai popup di dashboard
--     (sekali per sesi browser; setelah ditutup tidak muncul lagi
--     sampai tab baru dibuka atau pengumuman diubah).
--
-- Backfill sekali
--   Pengumuman yang sudah disematkan sebelum migrasi ini dianggap
--   popup agar pengumuman penting yang sudah ada langsung tampil.
--   Penanda di organization_settings mencegah backfill terulang
--   saat apply_all.sql dijalankan ulang.
--
-- RPC save_announcement
--   Menerima parameter kelima p_popup (default false). Tanda
--   tangan 4 argumen dihapus; pemanggil 4 argumen tetap jalan
--   karena parameter kelima punya nilai bawaan.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

alter table public.announcements
  add column if not exists is_popup boolean not null default false;

comment on column public.announcements.is_popup is
  'Tampilkan sebagai popup saat anggota membuka aplikasi.';

-- ------------------------------------------------------------
-- 1. Backfill sekali untuk pengumuman tersemat yang sudah ada
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1
    from public.organization_settings
    where key = 'announcement_popup_v1'
      and value = 'true'::jsonb
  ) then
    return;
  end if;

  update public.announcements
  set is_popup = true
  where is_pinned
    and not is_popup;

  insert into public.organization_settings (key, value)
  values ('announcement_popup_v1', 'true'::jsonb)
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now();
end $$;

-- ------------------------------------------------------------
-- 2. save_announcement - tambah p_popup
-- ------------------------------------------------------------
drop function if exists public.save_announcement(uuid, text, text, boolean);

create or replace function public.save_announcement(
  p_id uuid,
  p_title text,
  p_body text,
  p_pinned boolean default false,
  p_popup boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('announcements.manage') then
    raise exception 'Hanya pengelola pengumuman yang dapat menyimpan pengumuman.'
      using errcode = '42501';
  end if;

  if char_length(v_title) < 3 or char_length(v_title) > 120 then
    raise exception 'Judul pengumuman harus 3 sampai 120 karakter.'
      using errcode = '22023';
  end if;

  if char_length(v_body) < 5 or char_length(v_body) > 4000 then
    raise exception 'Isi pengumuman harus 5 sampai 4000 karakter.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.announcements (
      title, body, is_pinned, is_popup, created_by
    )
    values (
      v_title, v_body, coalesce(p_pinned, false), coalesce(p_popup, false),
      v_actor
    )
    returning id into v_id;

    select to_jsonb(a) into v_after
    from public.announcements a
    where a.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'announcement.create', 'announcements', v_id, null, v_after);
  else
    select to_jsonb(a) into v_before
    from public.announcements a
    where a.id = p_id
    for update;

    if v_before is null then
      raise exception 'Pengumuman tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.announcements
    set title = v_title,
        body = v_body,
        is_pinned = coalesce(p_pinned, false),
        is_popup = coalesce(p_popup, false),
        updated_by = v_actor
    where id = p_id;

    select to_jsonb(a) into v_after
    from public.announcements a
    where a.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'announcement.update', 'announcements', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_announcement(uuid, text, text, boolean, boolean)
  from public, anon;
grant execute on function public.save_announcement(uuid, text, text, boolean, boolean)
  to authenticated;

notify pgrst, 'reload schema';
