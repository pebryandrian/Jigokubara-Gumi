-- ============================================================
-- Jigokubara-Gumi — Fase 1
-- 0002: Fungsi helper, guard profil, dan guard audit log
-- ============================================================

-- ------------------------------------------------------------
-- Helper akses (SECURITY DEFINER + search_path terkunci)
-- ------------------------------------------------------------
create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
  );
$$;

create or replace function public.is_oyabun()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    join public.ranks r on r.id = p.rank_id
    where p.id = auth.uid()
      and p.status = 'active'
      and r.name = 'Oyabun'
  );
$$;

create or replace function public.has_permission(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    public.is_oyabun()
    or exists (
      select 1
      from public.profiles p
      join public.rank_permissions rp on rp.rank_id = p.rank_id
      join public.permissions perm on perm.id = rp.permission_id
      where p.id = auth.uid()
        and p.status = 'active'
        and perm.code = p_code
    );
$$;

revoke all on function public.is_active_member() from public, anon;
revoke all on function public.is_oyabun() from public, anon;
revoke all on function public.has_permission(text) from public, anon;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_oyabun() to authenticated;
grant execute on function public.has_permission(text) to authenticated;

-- ------------------------------------------------------------
-- Cek ketersediaan username (dipanggil halaman registrasi)
-- ------------------------------------------------------------
create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    char_length(btrim(p_username)) between 3 and 24
    and btrim(p_username) ~ '^[a-zA-Z0-9._]+$'
    and not exists (
      select 1
      from public.profiles p
      where lower(p.username) = lower(btrim(p_username))
    );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- ------------------------------------------------------------
-- Guard: cegah eskalasi hak akses lewat UPDATE langsung
-- Kolom status/jabatan/persetujuan hanya boleh diubah oleh
-- Oyabun, service role, atau proses SQL administratif.
-- ------------------------------------------------------------
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allowed boolean;
  v_is_self boolean;
begin
  if new.id is distinct from old.id then
    raise exception 'ID profil tidak boleh diubah.'
      using errcode = '42501';
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'Tanggal pendaftaran tidak boleh diubah.'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status
     or new.rank_id is distinct from old.rank_id
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.rejection_reason is distinct from old.rejection_reason then

    v_is_self := auth.uid() is not null and old.id = auth.uid();

    -- User (termasuk Oyabun) tidak boleh mengubah kolom sensitif akunnya
    -- sendiri lewat UPDATE langsung. Perubahan oleh Oyabun untuk akun lain
    -- tetap diizinkan, dan RPC internal tetap berjalan.
    v_allowed :=
      (public.is_oyabun() and not v_is_self)
      or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (
        auth.uid() is null
        and session_user in ('postgres', 'supabase_admin')
      );

    if not v_allowed then
      raise exception 'Status, jabatan, dan kolom persetujuan hanya dapat diubah oleh Oyabun.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect_privileges on public.profiles;
create trigger profiles_protect_privileges
before update on public.profiles
for each row execute function public.protect_profile_privileges();

-- ------------------------------------------------------------
-- Guard audit log: insert-only, termasuk untuk service role
-- ------------------------------------------------------------
create or replace function public.prevent_activity_log_mutation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'activity_logs bersifat insert-only: perubahan dan penghapusan diblokir.'
    using errcode = '42501';
end;
$$;

drop trigger if exists activity_logs_block_update on public.activity_logs;
create trigger activity_logs_block_update
before update on public.activity_logs
for each row execute function public.prevent_activity_log_mutation();

drop trigger if exists activity_logs_block_delete on public.activity_logs;
create trigger activity_logs_block_delete
before delete on public.activity_logs
for each row execute function public.prevent_activity_log_mutation();

drop trigger if exists activity_logs_block_truncate on public.activity_logs;
create trigger activity_logs_block_truncate
before truncate on public.activity_logs
for each statement execute function public.prevent_activity_log_mutation();