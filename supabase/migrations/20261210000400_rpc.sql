-- ============================================================
-- Jigokubara-Gumi — Fase 1
-- 0004: RPC atomik manajemen anggota (Oyabun only)
-- Semua aksi menulis activity_logs dalam transaksi yang sama.
-- ============================================================

-- ------------------------------------------------------------
-- approve_member
-- ------------------------------------------------------------
create or replace function public.approve_member(
  p_user_id uuid,
  p_rank_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_rank_name text;
begin
  if v_actor is null or not public.is_oyabun() then
    raise exception 'Hanya Oyabun yang dapat menyetujui pendaftaran.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat mengubah akun sendiri.'
      using errcode = '42501';
  end if;

  select name into v_rank_name
  from public.ranks
  where id = p_rank_id;

  if v_rank_name is null then
    raise exception 'Jabatan tidak valid.'
      using errcode = '22023';
  end if;

  select to_jsonb(p) into v_before
  from public.profiles p
  where p.id = p_user_id
  for update;

  if v_before is null then
    raise exception 'Anggota tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  update public.profiles
  set status = 'active',
      rank_id = p_rank_id,
      rejection_reason = null,
      approved_by = v_actor,
      approved_at = now()
  where id = p_user_id;

  select to_jsonb(p) into v_after
  from public.profiles p
  where p.id = p_user_id;

  insert into public.activity_logs (
    actor_id, action, entity, entity_id, before, after
  )
  values (
    v_actor,
    'member.approve',
    'profiles',
    p_user_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.approve_member(uuid, uuid) from public, anon;
grant execute on function public.approve_member(uuid, uuid) to authenticated;

-- ------------------------------------------------------------
-- reject_member
-- ------------------------------------------------------------
create or replace function public.reject_member(
  p_user_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.is_oyabun() then
    raise exception 'Hanya Oyabun yang dapat menolak pendaftaran.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat mengubah akun sendiri.'
      using errcode = '42501';
  end if;

  if char_length(v_reason) < 5 then
    raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
      using errcode = '22023';
  end if;

  select to_jsonb(p) into v_before
  from public.profiles p
  where p.id = p_user_id
  for update;

  if v_before is null then
    raise exception 'Anggota tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  update public.profiles
  set status = 'rejected',
      rank_id = null,
      rejection_reason = left(v_reason, 500),
      approved_by = v_actor,
      approved_at = now()
  where id = p_user_id;

  select to_jsonb(p) into v_after
  from public.profiles p
  where p.id = p_user_id;

  insert into public.activity_logs (
    actor_id, action, entity, entity_id, before, after
  )
  values (
    v_actor,
    'member.reject',
    'profiles',
    p_user_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.reject_member(uuid, text) from public, anon;
grant execute on function public.reject_member(uuid, text) to authenticated;

-- ------------------------------------------------------------
-- change_member_rank
-- ------------------------------------------------------------
create or replace function public.change_member_rank(
  p_user_id uuid,
  p_rank_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_rank_name text;
begin
  if v_actor is null or not public.is_oyabun() then
    raise exception 'Hanya Oyabun yang dapat mengubah jabatan anggota.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat mengubah akun sendiri.'
      using errcode = '42501';
  end if;

  select name into v_rank_name
  from public.ranks
  where id = p_rank_id;

  if v_rank_name is null then
    raise exception 'Jabatan tidak valid.'
      using errcode = '22023';
  end if;

  select to_jsonb(p) into v_before
  from public.profiles p
  where p.id = p_user_id
  for update;

  if v_before is null then
    raise exception 'Anggota tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  update public.profiles
  set rank_id = p_rank_id
  where id = p_user_id;

  select to_jsonb(p) into v_after
  from public.profiles p
  where p.id = p_user_id;

  insert into public.activity_logs (
    actor_id, action, entity, entity_id, before, after
  )
  values (
    v_actor,
    'member.change_rank',
    'profiles',
    p_user_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.change_member_rank(uuid, uuid) from public, anon;
grant execute on function public.change_member_rank(uuid, uuid) to authenticated;

-- ------------------------------------------------------------
-- set_member_status
-- ------------------------------------------------------------
create or replace function public.set_member_status(
  p_user_id uuid,
  p_status public.member_status
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.is_oyabun() then
    raise exception 'Hanya Oyabun yang dapat mengubah status anggota.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat mengubah akun sendiri.'
      using errcode = '42501';
  end if;

  select to_jsonb(p) into v_before
  from public.profiles p
  where p.id = p_user_id
  for update;

  if v_before is null then
    raise exception 'Anggota tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_status = 'rejected' then
    update public.profiles
    set status = 'rejected',
        rank_id = null,
        rejection_reason = coalesce(
          nullif(btrim(rejection_reason), ''),
          'Status diubah menjadi ditolak oleh Oyabun.'
        ),
        approved_by = v_actor,
        approved_at = now()
    where id = p_user_id;
  elsif p_status = 'active' then
    update public.profiles
    set status = 'active',
        rejection_reason = null,
        approved_by = coalesce(approved_by, v_actor),
        approved_at = coalesce(approved_at, now())
    where id = p_user_id;
  else
    update public.profiles
    set status = p_status
    where id = p_user_id;
  end if;

  select to_jsonb(p) into v_after
  from public.profiles p
  where p.id = p_user_id;

  insert into public.activity_logs (
    actor_id, action, entity, entity_id, before, after
  )
  values (
    v_actor,
    'member.change_status',
    'profiles',
    p_user_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.set_member_status(uuid, public.member_status) from public, anon;
grant execute on function public.set_member_status(uuid, public.member_status) to authenticated;