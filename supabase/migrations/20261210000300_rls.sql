-- ============================================================
-- Jigokubara-Gumi — Fase 1
-- 0003: Row Level Security & grant minimum
-- ============================================================

alter table public.ranks enable row level security;
alter table public.permissions enable row level security;
alter table public.rank_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.activity_logs enable row level security;
alter table public.organization_settings enable row level security;

-- ------------------------------------------------------------
-- Grant dasar (RLS tetap menjadi lapisan utama)
-- ------------------------------------------------------------
revoke all on public.ranks from anon;
revoke all on public.permissions from anon;
revoke all on public.rank_permissions from anon;
revoke all on public.profiles from anon;
revoke all on public.activity_logs from anon;
revoke all on public.organization_settings from anon;

grant select on public.ranks to authenticated;
grant select on public.permissions to authenticated;
grant select on public.rank_permissions to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.activity_logs to authenticated;
grant select, insert, update, delete on public.organization_settings to authenticated;

-- Service role dipakai oleh klien admin server (fase berikutnya) dan skrip
-- pengecekan. Beri grant eksplisit karena default privilege Supabase tidak
-- selalu ikut terpasang pada tabel yang dibuat lewat SQL Editor.
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ------------------------------------------------------------
-- ranks / permissions / rank_permissions — baca untuk anggota login
-- ------------------------------------------------------------
drop policy if exists "ranks_select_authenticated" on public.ranks;
create policy "ranks_select_authenticated"
on public.ranks for select
to authenticated
using (true);

drop policy if exists "permissions_select_authenticated" on public.permissions;
create policy "permissions_select_authenticated"
on public.permissions for select
to authenticated
using (true);

drop policy if exists "rank_permissions_select_authenticated" on public.rank_permissions;
create policy "rank_permissions_select_authenticated"
on public.rank_permissions for select
to authenticated
using (true);

-- ------------------------------------------------------------
-- Direktori anggota aktif — hanya kolom non-sensitif.
-- View berjalan sebagai owner (security definer) agar kolom sensitif
-- seperti rejection_reason/approved_by tidak ikut terekspos, lalu
-- dibatasi lagi hanya untuk anggota aktif.
-- ------------------------------------------------------------
drop view if exists public.active_member_directory;
create view public.active_member_directory
with (security_invoker = false) as
select
  p.id,
  p.ic_name,
  p.username,
  p.status,
  p.rank_id,
  p.created_at,
  r.name as rank_name
from public.profiles p
left join public.ranks r on r.id = p.rank_id
where p.status = 'active'
  and public.is_active_member();

revoke all on public.active_member_directory from public, anon;
grant select on public.active_member_directory to authenticated, service_role;

-- ------------------------------------------------------------
-- profiles
-- ------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
on public.profiles for select
to authenticated
using (id = (select auth.uid()));

drop policy if exists "profiles_select_oyabun" on public.profiles;
create policy "profiles_select_oyabun"
on public.profiles for select
to authenticated
using (public.is_oyabun());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
on public.profiles for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

drop policy if exists "profiles_update_oyabun" on public.profiles;
create policy "profiles_update_oyabun"
on public.profiles for update
to authenticated
using (public.is_oyabun())
with check (public.is_oyabun());

-- Tidak ada policy INSERT/DELETE untuk profiles.
-- Pembuatan profil hanya lewat trigger auth.users; penghapusan mengikuti auth.users.

-- ------------------------------------------------------------
-- activity_logs — hanya baca, insert dilakukan RPC SECURITY DEFINER
-- ------------------------------------------------------------
drop policy if exists "activity_logs_select_audit" on public.activity_logs;
create policy "activity_logs_select_audit"
on public.activity_logs for select
to authenticated
using (public.has_permission('audit.read'));

-- Tidak ada policy INSERT/UPDATE/DELETE.
-- Trigger di 0002 tetap memblokir UPDATE/DELETE walaupun RLS dilewati.

-- ------------------------------------------------------------
-- organization_settings
-- ------------------------------------------------------------
drop policy if exists "organization_settings_select_active" on public.organization_settings;
create policy "organization_settings_select_active"
on public.organization_settings for select
to authenticated
using (public.is_active_member());

drop policy if exists "organization_settings_insert_manage" on public.organization_settings;
create policy "organization_settings_insert_manage"
on public.organization_settings for insert
to authenticated
with check (public.has_permission('settings.manage'));

drop policy if exists "organization_settings_update_manage" on public.organization_settings;
create policy "organization_settings_update_manage"
on public.organization_settings for update
to authenticated
using (public.has_permission('settings.manage'))
with check (public.has_permission('settings.manage'));

drop policy if exists "organization_settings_delete_manage" on public.organization_settings;
create policy "organization_settings_delete_manage"
on public.organization_settings for delete
to authenticated
using (public.has_permission('settings.manage'));