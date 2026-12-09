-- ============================================================
-- Jigokubara-Gumi — Bootstrap Oyabun pertama
-- ============================================================
-- LANGKAH:
--   1. Jalankan seluruh migrasi (termasuk seed) terlebih dahulu.
--   2. Daftarkan akun lewat /register lalu konfirmasi emailnya, ATAU
--      buat user lewat Supabase Dashboard > Authentication > Users.
--   3. Ganti nilai v_email di bawah dengan email akun tersebut.
--   4. Jalankan skrip ini di Supabase SQL Editor.
--   5. Keluar lalu masuk kembali ke aplikasi.
--
-- Skrip ini idempoten. Hanya menjadikan akun aktif + rank Oyabun.
-- ============================================================

do $$
declare
  v_email text := 'ganti-email@example.com';
  v_user_id uuid;
  v_rank_id uuid;
  v_ic_name text;
  v_email_prefix text;
  v_username text;
  v_before jsonb;
  v_after jsonb;
begin
  if lower(btrim(v_email)) = 'ganti-email@example.com' then
    raise exception 'Ganti v_email terlebih dahulu dengan email akun Oyabun yang sebenarnya.';
  end if;

  select
    u.id,
    coalesce(
      nullif(btrim(coalesce(u.raw_user_meta_data ->> 'ic_name', '')), ''),
      split_part(coalesce(u.email, 'oyabun'), '@', 1)
    )
  into v_user_id, v_ic_name
  from auth.users u
  where lower(u.email) = lower(btrim(v_email))
  limit 1;

  if v_user_id is null then
    raise exception 'Tidak ada auth user dengan email %. Daftarkan akun terlebih dahulu.', v_email;
  end if;

  select id into v_rank_id
  from public.ranks
  where name = 'Oyabun';

  if v_rank_id is null then
    raise exception 'Rank Oyabun belum ada. Jalankan migrasi/seed terlebih dahulu.';
  end if;

  select to_jsonb(p) into v_before
  from public.profiles p
  where p.id = v_user_id;

  select username into v_username
  from public.profiles
  where id = v_user_id;

  if v_username is null then
    v_email_prefix := lower(regexp_replace(
      split_part(coalesce(v_email, 'oyabun'), '@', 1),
      '[^a-z0-9._]',
      '',
      'g'
    ));
    v_email_prefix := left(v_email_prefix, 24);

    if char_length(v_email_prefix) < 3 then
      v_email_prefix := 'oyabun';
    end if;

    v_username := v_email_prefix;

    if exists (
      select 1
      from public.profiles p
      where lower(p.username) = lower(v_username)
        and p.id <> v_user_id
    ) then
      v_username := left(v_email_prefix, 19) || right(v_user_id::text, 4);
    end if;
  end if;

  insert into public.profiles (
    id, ic_name, username, status, rank_id, approved_at
  )
  values (
    v_user_id,
    v_ic_name,
    v_username,
    'active',
    v_rank_id,
    now()
  )
  on conflict (id) do update
  set status = 'active',
      rank_id = v_rank_id,
      rejection_reason = null,
      approved_at = now();

  select to_jsonb(p) into v_after
  from public.profiles p
  where p.id = v_user_id;

  insert into public.activity_logs (
    actor_id, action, entity, entity_id, before, after
  )
  values (
    null,
    'bootstrap.oyabun',
    'profiles',
    v_user_id,
    v_before,
    v_after
  );

  raise notice 'Akun % sekarang aktif sebagai Oyabun. Silakan login ulang.', v_email;
end
$$;