-- ============================================================
-- Jigokubara-Gumi — bundel migrasi (dibuat otomatis)
-- Jalankan seluruh berkas ini di Supabase SQL Editor.
-- Aman dijalankan ulang: seluruh pernyataan bersifat idempoten.
-- ============================================================

-- >>>>>>>>>> 20261210000100_schema.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 1
-- 0001: Tipe data, tabel inti, dan trigger dasar
-- ============================================================

-- gen_random_uuid() tersedia bawaan PostgreSQL 13+ (Supabase PG15+).

-- ------------------------------------------------------------
-- Enum status anggota
-- ------------------------------------------------------------
do $$
begin
  create type public.member_status as enum ('pending', 'active', 'rejected', 'suspended');
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Fungsi updated_at
-- ------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ------------------------------------------------------------
-- Jabatan
-- ------------------------------------------------------------
create table if not exists public.ranks (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- Permission granular
-- ------------------------------------------------------------
create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.rank_permissions (
  rank_id uuid not null references public.ranks (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (rank_id, permission_id)
);

-- ------------------------------------------------------------
-- Profil anggota (id = auth.users.id)
-- ------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  ic_name text not null
    check (char_length(btrim(ic_name)) between 1 and 80),
  username text not null
    check (username ~ '^[a-z0-9._]{3,24}$'),
  discord_id text,
  status public.member_status not null default 'pending',
  rank_id uuid references public.ranks (id) on delete set null,
  rejection_reason text,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username));

create index if not exists profiles_status_idx
  on public.profiles (status);

create index if not exists profiles_rank_id_idx
  on public.profiles (rank_id);

create index if not exists profiles_created_at_idx
  on public.profiles (created_at desc);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Audit log (insert-only)
-- ------------------------------------------------------------
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  -- Sengaja tanpa FK ke profiles: log harus tetap ada dan tidak berubah
  -- ketika akun anggota dihapus. actor_id menyimpan UUID pelaku.
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_logs_created_at_idx
  on public.activity_logs (created_at desc);

create index if not exists activity_logs_entity_idx
  on public.activity_logs (entity, entity_id);

-- ------------------------------------------------------------
-- Pengaturan organisasi (key-value JSONB)
-- ------------------------------------------------------------
create table if not exists public.organization_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

drop trigger if exists organization_settings_set_updated_at on public.organization_settings;
create trigger organization_settings_set_updated_at
before update on public.organization_settings
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Trigger: buat profil pending otomatis saat auth user baru dibuat
-- ------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ic_name text;
  v_username text;
begin
  v_ic_name := left(nullif(btrim(coalesce(
    new.raw_user_meta_data ->> 'ic_name',
    new.raw_user_meta_data ->> 'full_name',
    ''
  )), ''), 80);

  v_username := lower(nullif(btrim(coalesce(
    new.raw_user_meta_data ->> 'username',
    ''
  )), ''));

  if v_username is null or v_username = '' then
    v_username := lower(split_part(coalesce(new.email, 'anggota'), '@', 1));
  end if;

  v_username := regexp_replace(v_username, '[^a-z0-9._]', '', 'g');
  v_username := left(v_username, 24);

  if char_length(v_username) < 3 then
    v_username := 'anggota';
  end if;

  begin
    insert into public.profiles (id, ic_name, username, status)
    values (
      new.id,
      coalesce(v_ic_name, v_username),
      v_username,
      'pending'
    )
    on conflict (id) do nothing;
  exception
    when unique_violation then
      raise exception 'Username sudah digunakan.'
        using errcode = '23505';
  end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
-- <<<<<<<<<< 20261210000100_schema.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000200_helpers.sql >>>>>>>>>>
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
-- <<<<<<<<<< 20261210000200_helpers.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000300_rls.sql >>>>>>>>>>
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
-- <<<<<<<<<< 20261210000300_rls.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000400_rpc.sql >>>>>>>>>>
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
-- <<<<<<<<<< 20261210000400_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000500_seed.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 1
-- 0005: Seed jabatan, permission, dan pengaturan awal
-- ============================================================

insert into public.ranks (name, is_system)
values ('Oyabun', true), ('Aniki', true)
on conflict (name) do update set is_system = excluded.is_system;

insert into public.permissions (code, description)
values
  ('members.approve', 'Menyetujui atau menolak pendaftaran anggota'),
  ('members.manage', 'Mengubah jabatan dan status anggota'),
  ('treasury.read', 'Melihat saldo dan riwayat brankas'),
  ('treasury.write', 'Mencatat pemasukan, pengeluaran, dan setoran'),
  ('inventory.read', 'Melihat katalog dan stok inventaris'),
  ('inventory.manage', 'Mencatat pergerakan dan koreksi stok'),
  ('catalog.manage', 'Mengelola katalog, kategori, dan harga'),
  ('orders.review', 'Meninjau, menyetujui, dan menolak order'),
  ('deposits.review', 'Memverifikasi setoran wajib anggota'),
  ('deposits.rules', 'Mengatur aturan setoran wajib'),
  ('payroll.pay', 'Menandai pembayaran pendapatan anggota'),
  ('audit.read', 'Membaca audit log organisasi'),
  ('archives.manage', 'Mengelola arsip dokumen organisasi'),
  ('announcements.manage', 'Membuat dan mengelola pengumuman'),
  ('settings.manage', 'Mengubah pengaturan organisasi')
on conflict (code) do update set description = excluded.description;

-- Oyabun otomatis memiliki seluruh permission.
insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Oyabun'
on conflict do nothing;

-- Default Aniki: operasional keuangan dan inventaris.
-- Sengaja TANPA members.approve, members.manage, settings.manage, dan audit.read.
insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Aniki'
  and p.code in (
    'treasury.read',
    'treasury.write',
    'inventory.read',
    'inventory.manage',
    'catalog.manage',
    'orders.review',
    'deposits.review',
    'deposits.rules',
    'payroll.pay'
  )
on conflict do nothing;

insert into public.organization_settings (key, value)
values ('org_name', to_jsonb('Jigokubara-Gumi'::text))
on conflict (key) do nothing;

-- Segarkan cache skema PostgREST agar tabel, view, dan RPC langsung terdeteksi.
notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210000500_seed.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000600_inventory.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 2 (Brankas)
-- 0006: Kategori, barang, riwayat stok, dan view stok
-- ============================================================

-- ------------------------------------------------------------
-- Enum
-- ------------------------------------------------------------
do $$
begin
  create type public.item_unit as enum ('pcs', 'paket', 'clip');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.currency_kind as enum ('bersih', 'kotor');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.stock_movement_type as enum (
    'restock', 'order', 'setoran', 'koreksi'
  );
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Kategori barang
-- ------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (char_length(btrim(name)) between 2 and 60),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists categories_name_lower_unique
  on public.categories (lower(btrim(name)));

create index if not exists categories_sort_idx
  on public.categories (sort_order, name);

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
before update on public.categories
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Barang
-- Harga disimpan sebagai angka polos; jenis mata uang menentukan
-- apakah nilainya Uang Putih (bersih) atau Uang Merah (kotor).
-- ------------------------------------------------------------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id) on delete restrict,
  name text not null
    check (char_length(btrim(name)) between 2 and 80),
  subcategory text,
  unit public.item_unit not null default 'pcs',
  pack_contents text,
  sell_price numeric(14, 2)
    check (sell_price is null or sell_price >= 0),
  deposit_price numeric(14, 2)
    check (deposit_price is null or deposit_price >= 0),
  currency public.currency_kind not null default 'bersih',
  min_stock integer not null default 0 check (min_stock >= 0),
  image_path text,
  description text,
  requires_deposit boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists items_category_name_lower_unique
  on public.items (category_id, lower(btrim(name)));

create index if not exists items_category_idx
  on public.items (category_id, sort_order, name);

create index if not exists items_active_idx
  on public.items (is_active);

drop trigger if exists items_set_updated_at on public.items;
create trigger items_set_updated_at
before update on public.items
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Riwayat stok (insert-only)
-- quantity bertanda: positif menambah, negatif mengurangi.
-- ------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete restrict,
  movement_type public.stock_movement_type not null,
  quantity integer not null check (quantity <> 0),
  reference_id uuid,
  -- Tanpa FK: riwayat harus tetap utuh walau akun dihapus.
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_item_idx
  on public.stock_movements (item_id, created_at desc);

create index if not exists stock_movements_created_idx
  on public.stock_movements (created_at desc);

create index if not exists stock_movements_reference_idx
  on public.stock_movements (reference_id)
  where reference_id is not null;

-- ------------------------------------------------------------
-- Guard 1: stok tidak boleh negatif.
-- Kunci baris items agar dua transaksi serentak diproses berurutan.
-- ------------------------------------------------------------
create or replace function public.guard_stock_not_negative()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current integer;
begin
  perform 1
  from public.items
  where id = new.item_id
  for update;

  select coalesce(sum(m.quantity), 0)::integer
  into v_current
  from public.stock_movements m
  where m.item_id = new.item_id;

  if v_current + new.quantity < 0 then
    raise exception 'Stok tidak mencukupi: tersedia %, diminta %.',
      v_current, abs(new.quantity)
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists stock_movements_guard_negative on public.stock_movements;
create trigger stock_movements_guard_negative
before insert on public.stock_movements
for each row execute function public.guard_stock_not_negative();

-- ------------------------------------------------------------
-- Guard 2: riwayat stok tidak boleh diubah atau dihapus
-- ------------------------------------------------------------
create or replace function public.prevent_stock_movement_mutation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'Riwayat stok bersifat insert-only: perubahan dan penghapusan diblokir.'
    using errcode = '42501';
end;
$$;

drop trigger if exists stock_movements_block_update on public.stock_movements;
create trigger stock_movements_block_update
before update on public.stock_movements
for each row execute function public.prevent_stock_movement_mutation();

drop trigger if exists stock_movements_block_delete on public.stock_movements;
create trigger stock_movements_block_delete
before delete on public.stock_movements
for each row execute function public.prevent_stock_movement_mutation();

drop trigger if exists stock_movements_block_truncate on public.stock_movements;
create trigger stock_movements_block_truncate
before truncate on public.stock_movements
for each statement execute function public.prevent_stock_movement_mutation();

-- ------------------------------------------------------------
-- View stok per barang.
-- reserved_stock disiapkan untuk Fase 3 (order menunggu); saat ini 0.
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(sum(m.quantity), 0)::integer as physical_stock,
  0::integer as reserved_stock,
  coalesce(sum(m.quantity), 0)::integer as available_stock,
  case
    when coalesce(sum(m.quantity), 0) <= 0 then 'habis'
    when i.min_stock > 0 and coalesce(sum(m.quantity), 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when i.sell_price is null then null
    else round(coalesce(sum(m.quantity), 0) * i.sell_price, 2)
  end as stock_value
from public.items i
left join public.stock_movements m on m.item_id = i.id
group by i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.categories enable row level security;
alter table public.items enable row level security;
alter table public.stock_movements enable row level security;

revoke all on public.categories from anon;
revoke all on public.items from anon;
revoke all on public.stock_movements from anon;

-- Baca untuk anggota aktif; seluruh penulisan lewat RPC SECURITY DEFINER.
grant select on public.categories to authenticated;
grant select on public.items to authenticated;
grant select on public.stock_movements to authenticated;

grant usage on schema public to service_role;
grant all privileges on public.categories to service_role;
grant all privileges on public.items to service_role;
grant all privileges on public.stock_movements to service_role;
grant select on public.item_stock to service_role;

drop policy if exists "categories_select_active" on public.categories;
create policy "categories_select_active"
on public.categories for select
to authenticated
using (public.is_active_member());

drop policy if exists "items_select_active" on public.items;
create policy "items_select_active"
on public.items for select
to authenticated
using (public.is_active_member());

drop policy if exists "stock_movements_select_active" on public.stock_movements;
create policy "stock_movements_select_active"
on public.stock_movements for select
to authenticated
using (public.is_active_member());

-- Sengaja tanpa policy INSERT/UPDATE/DELETE pada ketiga tabel.
-- Penulisan hanya dapat terjadi melalui RPC di migrasi 0007.

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210000600_inventory.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000700_inventory_rpc.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 2 (Brankas)
-- 0007: RPC atomik katalog dan pergerakan stok
-- Setiap aksi menulis activity_logs dalam transaksi yang sama.
-- ============================================================

-- ------------------------------------------------------------
-- save_category — buat atau ubah kategori
-- ------------------------------------------------------------
create or replace function public.save_category(
  p_id uuid,
  p_name text,
  p_description text,
  p_sort_order integer,
  p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah kategori.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Nama kategori harus 2 sampai 60 karakter.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.categories (name, description, sort_order, is_active)
    values (
      v_name,
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_sort_order, 0),
      coalesce(p_is_active, true)
    )
    returning id into v_id;

    select to_jsonb(c) into v_after from public.categories c where c.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'category.create', 'categories', v_id, null, v_after);
  else
    select to_jsonb(c) into v_before
    from public.categories c
    where c.id = p_id
    for update;

    if v_before is null then
      raise exception 'Kategori tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.categories
    set name = v_name,
        description = nullif(btrim(coalesce(p_description, '')), ''),
        sort_order = coalesce(p_sort_order, sort_order),
        is_active = coalesce(p_is_active, is_active)
    where id = p_id;

    select to_jsonb(c) into v_after from public.categories c where c.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'category.update', 'categories', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Nama kategori sudah digunakan.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_category(uuid, text, text, integer, boolean)
  from public, anon;
grant execute on function public.save_category(uuid, text, text, integer, boolean)
  to authenticated;

-- ------------------------------------------------------------
-- save_item — buat atau ubah barang
-- ------------------------------------------------------------
create or replace function public.save_item(
  p_id uuid,
  p_category_id uuid,
  p_name text,
  p_subcategory text,
  p_unit public.item_unit,
  p_pack_contents text,
  p_sell_price numeric,
  p_deposit_price numeric,
  p_currency public.currency_kind,
  p_min_stock integer,
  p_description text,
  p_requires_deposit boolean,
  p_is_active boolean,
  p_sort_order integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah barang.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Nama barang harus 2 sampai 80 karakter.'
      using errcode = '22023';
  end if;

  if not exists (select 1 from public.categories c where c.id = p_category_id) then
    raise exception 'Kategori tidak valid.'
      using errcode = '22023';
  end if;

  if p_sell_price is not null and p_sell_price < 0 then
    raise exception 'Harga jual tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_deposit_price is not null and p_deposit_price < 0 then
    raise exception 'Harga setor tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_min_stock is not null and p_min_stock < 0 then
    raise exception 'Ambang stok minimum tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.items (
      category_id, name, subcategory, unit, pack_contents,
      sell_price, deposit_price, currency, min_stock,
      description, requires_deposit, is_active, sort_order
    )
    values (
      p_category_id,
      v_name,
      nullif(btrim(coalesce(p_subcategory, '')), ''),
      coalesce(p_unit, 'pcs'),
      nullif(btrim(coalesce(p_pack_contents, '')), ''),
      p_sell_price,
      p_deposit_price,
      coalesce(p_currency, 'bersih'),
      coalesce(p_min_stock, 0),
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_requires_deposit, false),
      coalesce(p_is_active, true),
      coalesce(p_sort_order, 0)
    )
    returning id into v_id;

    select to_jsonb(i) into v_after from public.items i where i.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'item.create', 'items', v_id, null, v_after);
  else
    select to_jsonb(i) into v_before
    from public.items i
    where i.id = p_id
    for update;

    if v_before is null then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.items
    set category_id = p_category_id,
        name = v_name,
        subcategory = nullif(btrim(coalesce(p_subcategory, '')), ''),
        unit = coalesce(p_unit, unit),
        pack_contents = nullif(btrim(coalesce(p_pack_contents, '')), ''),
        sell_price = p_sell_price,
        deposit_price = p_deposit_price,
        currency = coalesce(p_currency, currency),
        min_stock = coalesce(p_min_stock, min_stock),
        description = nullif(btrim(coalesce(p_description, '')), ''),
        requires_deposit = coalesce(p_requires_deposit, requires_deposit),
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order)
    where id = p_id;

    select to_jsonb(i) into v_after from public.items i where i.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'item.update', 'items', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Barang dengan nama tersebut sudah ada di kategori ini.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer
) from public, anon;
grant execute on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer
) to authenticated;

-- ------------------------------------------------------------
-- record_stock_movement — restock / order / setoran / koreksi
-- ------------------------------------------------------------
create or replace function public.record_stock_movement(
  p_item_id uuid,
  p_type public.stock_movement_type,
  p_quantity integer,
  p_note text,
  p_reference_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := btrim(coalesce(p_note, ''));
  v_before integer;
  v_after integer;
  v_id uuid;
  v_item_name text;
begin
  if v_actor is null or not public.has_permission('inventory.manage') then
    raise exception 'Hanya pengelola inventaris yang dapat mencatat pergerakan stok.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity = 0 then
    raise exception 'Jumlah pergerakan stok tidak boleh nol.'
      using errcode = '22023';
  end if;

  if p_type = 'koreksi' and char_length(v_note) < 5 then
    raise exception 'Koreksi stok wajib menyertakan alasan minimal 5 karakter.'
      using errcode = '22023';
  end if;

  -- Kunci baris barang agar perhitungan stok sebelum/sesudah konsisten.
  select i.name into v_item_name
  from public.items i
  where i.id = p_item_id
  for update;

  if v_item_name is null then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  select coalesce(sum(m.quantity), 0)::integer
  into v_before
  from public.stock_movements m
  where m.item_id = p_item_id;

  insert into public.stock_movements (
    item_id, movement_type, quantity, reference_id, actor_id, note
  )
  values (
    p_item_id,
    p_type,
    p_quantity,
    p_reference_id,
    v_actor,
    nullif(v_note, '')
  )
  returning id into v_id;

  v_after := v_before + p_quantity;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'stock.' || p_type::text,
    'stock_movements',
    v_id,
    jsonb_build_object(
      'item_id', p_item_id,
      'item_name', v_item_name,
      'physical_stock', v_before
    ),
    jsonb_build_object(
      'item_id', p_item_id,
      'item_name', v_item_name,
      'physical_stock', v_after,
      'quantity', p_quantity,
      'note', nullif(v_note, '')
    )
  );

  return v_id;
end;
$$;

revoke all on function public.record_stock_movement(
  uuid, public.stock_movement_type, integer, text, uuid
) from public, anon;
grant execute on function public.record_stock_movement(
  uuid, public.stock_movement_type, integer, text, uuid
) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210000700_inventory_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000800_inventory_seed.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 2 (Brankas)
-- 0008: Jabatan Waka, penyesuaian izin, dan katalog awal
-- ============================================================

-- ------------------------------------------------------------
-- Jabatan Waka (pengelola operasional) sesuai PRD v2
-- ------------------------------------------------------------
insert into public.ranks (name, is_system)
values ('Waka', true)
on conflict (name) do update set is_system = excluded.is_system;

-- Oyabun selalu memegang seluruh permission yang ada.
insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Oyabun'
on conflict do nothing;

-- ------------------------------------------------------------
-- Aniki = anggota: lihat katalog & brankas, buat order,
-- input setoran, lihat pendapatan sendiri.
-- ------------------------------------------------------------
delete from public.rank_permissions rp
using public.ranks r, public.permissions p
where rp.rank_id = r.id
  and rp.permission_id = p.id
  and r.name = 'Aniki';

insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Aniki'
  and p.code in ('inventory.read', 'treasury.read')
on conflict do nothing;

-- ------------------------------------------------------------
-- Waka = seluruh hak Aniki + pengelolaan operasional.
-- Tanpa members.approve, members.manage, settings.manage, audit.read.
-- ------------------------------------------------------------
delete from public.rank_permissions rp
using public.ranks r, public.permissions p
where rp.rank_id = r.id
  and rp.permission_id = p.id
  and r.name = 'Waka';

insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Waka'
  and p.code in (
    'inventory.read',
    'inventory.manage',
    'catalog.manage',
    'treasury.read',
    'treasury.write',
    'orders.review',
    'deposits.review',
    'deposits.rules',
    'payroll.pay',
    'archives.manage',
    'announcements.manage'
  )
on conflict do nothing;

-- ------------------------------------------------------------
-- Kategori awal (lima kategori brankas)
-- ------------------------------------------------------------
insert into public.categories (name, description, sort_order)
values
  ('Disnaker', 'Barang halal hasil kerja legal.', 1),
  ('Barang Haram', 'Narkotika, bahan olahan, dan barang selundupan.', 2),
  (
    'Prepare',
    'Perlengkapan senjata: senjata, amunisi, dan vest/armor.',
    3
  ),
  ('Attachment', 'Attachment dan aksesori senjata.', 4),
  (
    'Alat Rampok/Heist',
    'Peralatan untuk aksi perampokan dan heist.',
    5
  )
on conflict do nothing;

-- ------------------------------------------------------------
-- Katalog awal (54 item) sesuai keputusan kategori terbaru
-- ------------------------------------------------------------
with data (
  category_name, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, sort_order
) as (
  values
    -- Disnaker (23)
    ('Disnaker', 'Bulu Ayam', null, 'paket', '100 Pcs', 15000, null, 'bersih', 1),
    ('Disnaker', 'Bulu Babi', null, 'paket', '100 Pcs', 22000, null, 'bersih', 2),
    ('Disnaker', 'Bulu Rubah', null, 'paket', '100 Pcs', 30000, null, 'bersih', 3),
    ('Disnaker', 'Kain', null, 'paket', '80 Pcs', 16000, null, 'bersih', 4),
    ('Disnaker', 'Baju', null, 'paket', '40 Pcs', 17000, null, 'bersih', 5),
    ('Disnaker', 'Paketan Tambang', null, 'paket', '21 Emas, 42 Besi, 56 Tembaga', 12000, null, 'bersih', 6),
    ('Disnaker', 'Alumunium powder', null, 'paket', '100 Pcs', 12000, null, 'bersih', 7),
    ('Disnaker', 'Iron powder', null, 'paket', '100 Pcs', 12000, null, 'bersih', 8),
    ('Disnaker', 'Metalscrap', null, 'paket', '100 Pcs', 14000, null, 'bersih', 9),
    ('Disnaker', 'Alumunium', null, 'paket', '100 Pcs', 14000, null, 'bersih', 10),
    ('Disnaker', 'Berlian', null, 'pcs', null, 3000, null, 'bersih', 11),
    ('Disnaker', 'Kaca', null, 'paket', '100 Pcs', 25000, null, 'bersih', 12),
    ('Disnaker', 'Botol', null, 'paket', '100 Pcs', 25000, null, 'bersih', 13),
    ('Disnaker', 'Plastik', null, 'paket', '100 Pcs', 14000, null, 'bersih', 14),
    ('Disnaker', 'Karet', null, 'paket', '100 Pcs', 10000, null, 'bersih', 15),
    ('Disnaker', 'Karung', null, 'paket', '100 Pcs', 12000, null, 'bersih', 16),
    ('Disnaker', 'Baja', null, 'paket', '100 Pcs', 14000, null, 'bersih', 17),
    ('Disnaker', 'Kayu Kemasan', null, 'paket', '100 Pcs', 14000, null, 'bersih', 18),
    ('Disnaker', 'Serbuk Kayu', null, 'paket', '100 Pcs', 14000, null, 'bersih', 19),
    ('Disnaker', 'Kotoran Hewan', null, 'paket', '100 Pcs', 14000, null, 'bersih', 20),
    ('Disnaker', 'Kulit Babi', null, 'paket', '36 Pcs', 18000, null, 'bersih', 21),
    ('Disnaker', 'Kulit Rusa', null, 'paket', '16 Pcs', 15000, null, 'bersih', 22),
    ('Disnaker', 'Pupuk', null, 'pcs', null, 1000, null, 'bersih', 23),

    -- Barang Haram (12)
    ('Barang Haram', 'Bibit jamur', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 1),
    ('Barang Haram', 'Jamur Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 2),
    ('Barang Haram', 'Paketan Jamur', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 3),
    ('Barang Haram', 'Bibit Singkong', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 4),
    ('Barang Haram', 'Singkong Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 5),
    ('Barang Haram', 'Paketan Singkong', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 6),
    ('Barang Haram', 'Bibit Borax', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 7),
    ('Barang Haram', 'Borax Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 8),
    ('Barang Haram', 'Paketan Borax', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 9),
    ('Barang Haram', 'Kulit Jadi', 'Bahan Olahan', 'pcs', null, null, null, 'bersih', 10),
    ('Barang Haram', 'Kulit Singa Mentah', 'Bahan Olahan', 'pcs', null, null, null, 'bersih', 11),
    ('Barang Haram', 'Rolex', 'Hasil Jewelry', 'pcs', null, null, null, 'bersih', 12),

    -- Prepare (11): senjata, armor/vest, amunisi
    ('Prepare', 'PYTHON', 'Senjata', 'pcs', null, null, null, 'bersih', 1),
    ('Prepare', 'SMG MK2', 'Senjata', 'pcs', null, null, null, 'bersih', 2),
    ('Prepare', 'COMBAT', 'Senjata', 'pcs', null, null, null, 'bersih', 3),
    ('Prepare', 'Medium Armor', 'Armor', 'pcs', null, null, null, 'bersih', 4),
    ('Prepare', 'Small Armor', 'Armor', 'pcs', null, null, null, 'bersih', 5),
    ('Prepare', 'Light Armor', 'Armor', 'pcs', null, null, null, 'bersih', 6),
    ('Prepare', 'Peluru .50 BMG', 'Amunisi', 'pcs', null, null, null, 'bersih', 7),
    ('Prepare', 'Peluru 7.62x39', 'Amunisi', 'pcs', null, null, null, 'bersih', 8),
    ('Prepare', 'Peluru .44 Magnum', 'Amunisi', 'pcs', null, null, null, 'bersih', 9),
    ('Prepare', 'Peluru 9mm', 'Amunisi', 'pcs', null, null, null, 'bersih', 10),
    ('Prepare', 'Peluru .22 Long Rifle', 'Amunisi', 'pcs', null, null, null, 'bersih', 11),

    -- Attachment (4)
    ('Attachment', 'EXTENDED PISTOL', null, 'pcs', null, 80000, null, 'kotor', 1),
    ('Attachment', 'EXTENDED SMG', null, 'pcs', null, 80000, null, 'kotor', 2),
    ('Attachment', 'SUPRESOR SMG', null, 'pcs', null, 70000, null, 'kotor', 3),
    ('Attachment', 'COMPENSATOR PYTHON', null, 'pcs', null, 120000, null, 'kotor', 4),

    -- Alat Rampok/Heist (4)
    ('Alat Rampok/Heist', 'Thermite', null, 'pcs', null, null, null, 'bersih', 1),
    ('Alat Rampok/Heist', 'USB Virus', null, 'pcs', null, null, null, 'bersih', 2),
    ('Alat Rampok/Heist', 'Alat Peretas', null, 'pcs', null, null, null, 'bersih', 3),
    ('Alat Rampok/Heist', 'Lockpick', null, 'pcs', null, null, null, 'bersih', 4)
)
insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, sort_order
)
select
  c.id, d.name, d.subcategory, d.unit::public.item_unit, d.pack_contents,
  d.sell_price::numeric, d.deposit_price::numeric,
  d.currency::public.currency_kind, d.sort_order
from data d
join public.categories c on lower(btrim(c.name)) = lower(btrim(d.category_name))
where not exists (
  -- Cek nama secara global, bukan per kategori: item yang sudah dipindah
  -- ke kategori lain tidak boleh di-seed ulang sebagai duplikat.
  select 1
  from public.items i
  where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- Harga setor awal = harga jual, agar modul setoran langsung bisa
-- dipakai. Waka dapat mengubahnya lewat Kelola Barang.
-- Hanya mengisi yang masih kosong, jadi perubahan manual tidak tertimpa.
-- ------------------------------------------------------------
update public.items
set deposit_price = sell_price
where deposit_price is null
  and sell_price is not null;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210000800_inventory_seed.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210000900_orders.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 3 (Order)
-- 0009: Order, item order, reservasi stok, dan RLS
-- ============================================================

do $$
begin
  create type public.order_status as enum (
    'menunggu', 'disetujui', 'ditolak', 'selesai', 'dibatalkan'
  );
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Order
-- total dipisah per jenis uang karena satu order bisa memuat
-- barang Uang Putih dan Uang Merah sekaligus.
-- ------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  status public.order_status not null default 'menunggu',
  total_bersih numeric(14, 2) not null default 0 check (total_bersih >= 0),
  total_kotor numeric(14, 2) not null default 0 check (total_kotor >= 0),
  note text,
  rejection_reason text,
  processed_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_user_idx
  on public.orders (user_id, created_at desc);

create index if not exists orders_status_idx
  on public.orders (status, created_at desc);

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Item order (snapshot nama, satuan, dan harga saat order dibuat)
-- ------------------------------------------------------------
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  item_name text not null,
  unit public.item_unit not null,
  quantity integer not null check (quantity > 0),
  price_snapshot numeric(14, 2),
  currency_snapshot public.currency_kind not null,
  subtotal numeric(14, 2),
  created_at timestamptz not null default now()
);

create index if not exists order_items_order_idx
  on public.order_items (order_id);

create index if not exists order_items_item_idx
  on public.order_items (item_id);

-- ------------------------------------------------------------
-- Reservasi stok: jumlah pada order berstatus menunggu
-- ------------------------------------------------------------
create or replace function public.reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(oi.quantity), 0)::integer
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.item_id = p_item_id
    and o.status = 'menunggu';
$$;

revoke all on function public.reserved_stock_of(uuid) from public, anon;
grant execute on function public.reserved_stock_of(uuid) to authenticated;

-- ------------------------------------------------------------
-- View stok: physical - reserved, dihitung ulang dari riwayat
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  coalesce(r.total, 0)::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0))::integer as available_stock,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) <= 0 then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when i.sell_price is null then null
    else round(coalesce(m.total, 0) * i.sell_price, 2)
  end as stock_value
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- Guard stok: fisik tidak boleh negatif DAN tidak boleh
-- lebih kecil dari jumlah yang sedang dicadangkan.
-- ------------------------------------------------------------
create or replace function public.guard_stock_not_negative()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current integer;
  v_reserved integer;
  v_next integer;
begin
  perform 1
  from public.items
  where id = new.item_id
  for update;

  select coalesce(sum(m.quantity), 0)::integer
  into v_current
  from public.stock_movements m
  where m.item_id = new.item_id;

  v_next := v_current + new.quantity;

  if v_next < 0 then
    raise exception 'Stok tidak mencukupi: tersedia %, diminta %.',
      v_current, abs(new.quantity)
      using errcode = '23514';
  end if;

  v_reserved := public.reserved_stock_of(new.item_id);

  if v_next < v_reserved then
    raise exception 'Stok fisik (%) tidak boleh lebih kecil dari stok yang dicadangkan (%).',
      v_next, v_reserved
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

revoke all on public.orders from anon;
revoke all on public.order_items from anon;

grant select on public.orders to authenticated;
grant select on public.order_items to authenticated;

grant all privileges on public.orders to service_role;
grant all privileges on public.order_items to service_role;

drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own"
on public.orders for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "orders_select_review" on public.orders;
create policy "orders_select_review"
on public.orders for select
to authenticated
using (public.has_permission('orders.review'));

drop policy if exists "order_items_select" on public.order_items;
create policy "order_items_select"
on public.order_items for select
to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_items.order_id
      and (
        o.user_id = (select auth.uid())
        or public.has_permission('orders.review')
      )
  )
);

-- Tanpa policy INSERT/UPDATE/DELETE: semua penulisan lewat RPC 0010.

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210000900_orders.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001000_orders_rpc.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 3 (Order)
-- 0010: RPC atomik order
-- Semua aksi menulis activity_logs dalam transaksi yang sama.
-- ============================================================

-- ------------------------------------------------------------
-- create_order
-- p_items: [{ "item_id": uuid, "quantity": int }, ...]
-- Stok yang diminta langsung tercadang lewat status 'menunggu'.
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat order.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Order harus berisi minimal satu barang.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu order maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada order tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua order serentak mengambil stok yang sama.
    select i.id, i.name, i.unit, i.sell_price, i.currency, i.is_active
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    v_subtotal := case
      when v_item.sell_price is null then null
      else round(v_item.sell_price * v_row.quantity, 2)
    end;

    if v_subtotal is not null then
      if v_item.currency = 'kotor' then
        v_total_kotor := v_total_kotor + v_subtotal;
      else
        v_total_bersih := v_total_bersih + v_subtotal;
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_item.sell_price,
      'currency', v_item.currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note
  )
  values (v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note)
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text) from public, anon;
grant execute on function public.create_order(jsonb, text) to authenticated;

-- ------------------------------------------------------------
-- decide_order — ACC atau tolak
-- ------------------------------------------------------------
create or replace function public.decide_order(
  p_order_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_before jsonb;
  v_after jsonb;
  v_item record;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau order yang dapat memproses order.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.status <> 'menunggu' then
    raise exception 'Order ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_order.user_id = v_actor then
    raise exception 'Tidak dapat memproses order sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_order);

  if p_approve then
    update public.orders
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_order_id;

    -- Status sudah berubah, jadi reservasi order ini otomatis lepas.
    -- Stok fisik baru dikurangi di sini.
    for v_item in
      select item_id, item_name, quantity
      from public.order_items
      where order_id = p_order_id
      order by item_id
    loop
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_item.item_id,
        'order',
        -v_item.quantity,
        p_order_id,
        v_actor,
        'ACC order'
      );
    end loop;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.orders
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_order_id;
  end if;

  select to_jsonb(o) into v_after from public.orders o where o.id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'order.approve' else 'order.reject' end,
    'orders',
    p_order_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_order(uuid, boolean, text) from public, anon;
grant execute on function public.decide_order(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------
-- complete_order — barang sudah diserahkan di dalam game
-- ------------------------------------------------------------
create or replace function public.complete_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau order yang dapat menyelesaikan order.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.status <> 'disetujui' then
    raise exception 'Hanya order yang sudah disetujui yang dapat diselesaikan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_order);

  update public.orders
  set status = 'selesai',
      completed_at = now()
  where id = p_order_id;

  select to_jsonb(o) into v_after from public.orders o where o.id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'order.complete', 'orders', p_order_id, v_before, v_after);
end;
$$;

revoke all on function public.complete_order(uuid) from public, anon;
grant execute on function public.complete_order(uuid) to authenticated;

-- ------------------------------------------------------------
-- cancel_order — anggota membatalkan order miliknya yang masih menunggu
-- ------------------------------------------------------------
create or replace function public.cancel_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.user_id <> v_actor then
    raise exception 'Hanya pemilik order yang dapat membatalkannya.'
      using errcode = '42501';
  end if;

  if v_order.status <> 'menunggu' then
    raise exception 'Hanya order yang masih menunggu dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_order);

  update public.orders
  set status = 'dibatalkan',
      decided_at = now()
  where id = p_order_id;

  select to_jsonb(o) into v_after from public.orders o where o.id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'order.cancel', 'orders', p_order_id, v_before, v_after);
end;
$$;

revoke all on function public.cancel_order(uuid) from public, anon;
grant execute on function public.cancel_order(uuid) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001000_orders_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001100_categories.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 3
-- 0011: Penyesuaian kategori brankas menjadi lima
-- Disnaker, Barang Haram, Prepare, Attachment, Alat Rampok/Heist
--
-- Migrasi ini sekaligus menjadi perbaikan untuk basis data lama:
-- 1. menghapus item duplikat yang tidak punya riwayat,
-- 2. memindahkan item ke kategori yang benar,
-- 3. menghapus kategori "Hasil Jewelry" yang tidak dipakai lagi.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kategori final
-- ------------------------------------------------------------
insert into public.categories (name, description, sort_order, is_active)
values
  ('Disnaker', 'Barang halal hasil kerja legal.', 1, true),
  ('Barang Haram', 'Narkotika, bahan olahan, dan barang selundupan.', 2, true),
  (
    'Prepare',
    'Perlengkapan senjata: senjata, amunisi, dan vest/armor.',
    3,
    true
  ),
  ('Attachment', 'Attachment dan aksesori senjata.', 4, true),
  (
    'Alat Rampok/Heist',
    'Peralatan untuk aksi perampokan dan heist.',
    5,
    true
  )
on conflict do nothing;

update public.categories set sort_order = 1 where lower(btrim(name)) = 'disnaker';
update public.categories set sort_order = 2 where lower(btrim(name)) = 'barang haram';
update public.categories set sort_order = 3 where lower(btrim(name)) = 'prepare';
update public.categories set sort_order = 4 where lower(btrim(name)) = 'attachment';
update public.categories set sort_order = 5 where lower(btrim(name)) = 'alat rampok/heist';

update public.categories
set description = 'Barang halal hasil kerja legal.'
where lower(btrim(name)) = 'disnaker'
  and (description is null or btrim(description) = '');

update public.categories
set description = 'Narkotika, bahan olahan, dan barang selundupan.'
where lower(btrim(name)) = 'barang haram'
  and (description is null or btrim(description) = '');

-- ------------------------------------------------------------
-- 2. Bersihkan duplikat dari seed lama
-- Item dengan nama sama dipertahankan satu: yang punya riwayat
-- stok/order lebih banyak, lalu yang paling lama dibuat.
-- Duplikat hanya dihapus bila belum punya riwayat apa pun.
-- ------------------------------------------------------------
with ranked as (
  select
    i.id,
    row_number() over (
      partition by lower(btrim(i.name))
      order by
        (select count(*) from public.stock_movements m where m.item_id = i.id) desc,
        (select count(*) from public.order_items oi where oi.item_id = i.id) desc,
        i.created_at asc,
        i.id asc
    ) as rn
  from public.items i
),
losers as (
  select r.id
  from ranked r
  where r.rn > 1
    and not exists (
      select 1 from public.stock_movements m where m.item_id = r.id
    )
    and not exists (
      select 1 from public.order_items oi where oi.item_id = r.id
    )
)
delete from public.items i
using losers l
where i.id = l.id;

-- ------------------------------------------------------------
-- 3. Pindahkan item ke kategori final
-- Guard NOT EXISTS mencegah bentrok bila nama sudah ada di
-- kategori tujuan (mis. sisa duplikat yang punya riwayat).
-- ------------------------------------------------------------
update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Prepare'
  and i.name in (
    'PYTHON',
    'SMG MK2',
    'COMBAT',
    'Medium Armor',
    'Small Armor',
    'Light Armor',
    'Peluru .50 BMG',
    'Peluru 7.62x39',
    'Peluru .44 Magnum',
    'Peluru 9mm',
    'Peluru .22 Long Rifle'
  )
  and not exists (
    select 1
    from public.items x
    where x.category_id = c.id
      and x.id <> i.id
      and lower(btrim(x.name)) = lower(btrim(i.name))
  );

update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Attachment'
  and i.name in (
    'EXTENDED PISTOL',
    'EXTENDED SMG',
    'SUPRESOR SMG',
    'COMPENSATOR PYTHON'
  )
  and not exists (
    select 1
    from public.items x
    where x.category_id = c.id
      and x.id <> i.id
      and lower(btrim(x.name)) = lower(btrim(i.name))
  );

update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Alat Rampok/Heist'
  and i.name in ('Thermite', 'USB Virus', 'Alat Peretas', 'Lockpick')
  and not exists (
    select 1
    from public.items x
    where x.category_id = c.id
      and x.id <> i.id
      and lower(btrim(x.name)) = lower(btrim(i.name))
  );

update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Barang Haram'
  and i.name = 'Rolex'
  and not exists (
    select 1
    from public.items x
    where x.category_id = c.id
      and x.id <> i.id
      and lower(btrim(x.name)) = lower(btrim(i.name))
  );

-- ------------------------------------------------------------
-- 4. Rapikan sub-kategori dan urutan tampil
-- ------------------------------------------------------------
update public.items
set subcategory = 'Senjata',
    sort_order = case name
      when 'PYTHON' then 1
      when 'SMG MK2' then 2
      when 'COMBAT' then 3
      else sort_order
    end
where name in ('PYTHON', 'SMG MK2', 'COMBAT');

update public.items
set subcategory = 'Armor',
    sort_order = case name
      when 'Medium Armor' then 4
      when 'Small Armor' then 5
      when 'Light Armor' then 6
      else sort_order
    end
where name in ('Medium Armor', 'Small Armor', 'Light Armor');

update public.items
set subcategory = 'Amunisi',
    sort_order = case name
      when 'Peluru .50 BMG' then 7
      when 'Peluru 7.62x39' then 8
      when 'Peluru .44 Magnum' then 9
      when 'Peluru 9mm' then 10
      when 'Peluru .22 Long Rifle' then 11
      else sort_order
    end
where name in (
  'Peluru .50 BMG',
  'Peluru 7.62x39',
  'Peluru .44 Magnum',
  'Peluru 9mm',
  'Peluru .22 Long Rifle'
);

update public.items
set subcategory = null,
    sort_order = case name
      when 'EXTENDED PISTOL' then 1
      when 'EXTENDED SMG' then 2
      when 'SUPRESOR SMG' then 3
      when 'COMPENSATOR PYTHON' then 4
      else sort_order
    end
where name in (
  'EXTENDED PISTOL',
  'EXTENDED SMG',
  'SUPRESOR SMG',
  'COMPENSATOR PYTHON'
);

update public.items
set subcategory = null,
    sort_order = case name
      when 'Thermite' then 1
      when 'USB Virus' then 2
      when 'Alat Peretas' then 3
      when 'Lockpick' then 4
      else sort_order
    end
where name in ('Thermite', 'USB Virus', 'Alat Peretas', 'Lockpick');

update public.items
set subcategory = 'Narkotika & Olahan'
where name in (
  'Bibit jamur',
  'Jamur Mentah',
  'Paketan Jamur',
  'Bibit Singkong',
  'Singkong Mentah',
  'Paketan Singkong',
  'Bibit Borax',
  'Borax Mentah',
  'Paketan Borax'
);

update public.items
set subcategory = 'Bahan Olahan'
where name in ('Kulit Jadi', 'Kulit Singa Mentah');

update public.items
set subcategory = 'Hasil Jewelry',
    sort_order = 12
where name = 'Rolex';

-- ------------------------------------------------------------
-- 5. Hapus kategori yang tidak dipakai lagi
-- ------------------------------------------------------------
delete from public.categories c
where lower(btrim(c.name)) = 'hasil jewelry'
  and not exists (
    select 1 from public.items i where i.category_id = c.id
  );

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001100_categories.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001200_treasury.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 4 (Treasury)
-- 0012: Dua saldo, buku besar transaksi, dan RLS
-- ============================================================

do $$
begin
  create type public.treasury_account_code as enum ('putih', 'merah');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.treasury_transaction_type as enum (
    'masuk', 'keluar', 'setoran', 'penarikan'
  );
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.treasury_transaction_status as enum (
    'menunggu', 'disetujui', 'ditolak'
  );
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Akun saldo: Uang Putih dan Uang Merah
-- ------------------------------------------------------------
create table if not exists public.treasury_accounts (
  id uuid primary key default gen_random_uuid(),
  code public.treasury_account_code not null unique,
  name text not null,
  description text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists treasury_accounts_set_updated_at on public.treasury_accounts;
create trigger treasury_accounts_set_updated_at
before update on public.treasury_accounts
for each row execute function public.set_updated_at();

insert into public.treasury_accounts (code, name, description, sort_order)
values
  ('putih', 'Uang Putih', 'Saldo dari kegiatan Disnaker/halal.', 1),
  ('merah', 'Uang Merah', 'Saldo dari kegiatan haram.', 2)
on conflict (code) do nothing;

-- ------------------------------------------------------------
-- Buku besar transaksi
-- Saldo TIDAK disimpan di kolom; selalu dihitung dari transaksi
-- berstatus disetujui agar tidak bisa melenceng.
-- ------------------------------------------------------------
create table if not exists public.treasury_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null
    references public.treasury_accounts (id) on delete restrict,
  type public.treasury_transaction_type not null,
  status public.treasury_transaction_status not null default 'menunggu',
  amount numeric(14, 2) not null check (amount > 0),
  description text not null
    check (char_length(btrim(description)) between 3 and 300),
  reference text,
  -- Tanpa FK: riwayat keuangan harus tetap utuh bila akun dihapus.
  created_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists treasury_transactions_account_idx
  on public.treasury_transactions (account_id, created_at desc);

create index if not exists treasury_transactions_status_idx
  on public.treasury_transactions (status, created_at desc);

create index if not exists treasury_transactions_type_idx
  on public.treasury_transactions (type, created_at desc);

drop trigger if exists treasury_transactions_set_updated_at
  on public.treasury_transactions;
create trigger treasury_transactions_set_updated_at
before update on public.treasury_transactions
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Saldo akun
-- ------------------------------------------------------------
create or replace function public.treasury_balance(p_account_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    sum(
      case
        when t.type in ('masuk', 'setoran') then t.amount
        else -t.amount
      end
    ),
    0
  )::numeric(14, 2)
  from public.treasury_transactions t
  where t.account_id = p_account_id
    and t.status = 'disetujui';
$$;

revoke all on function public.treasury_balance(uuid) from public, anon;
grant execute on function public.treasury_balance(uuid) to authenticated;

-- ------------------------------------------------------------
-- Guard: kolom inti transaksi tidak boleh diubah, status hanya
-- boleh berpindah dari menunggu ke disetujui/ditolak.
-- ------------------------------------------------------------
create or replace function public.protect_treasury_transaction()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.account_id is distinct from old.account_id
     or new.type is distinct from old.type
     or new.amount is distinct from old.amount
     or new.description is distinct from old.description
     or new.reference is distinct from old.reference
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Transaksi keuangan tidak boleh diubah. Buat transaksi koreksi baru.'
      using errcode = '42501';
  end if;

  if old.status <> 'menunggu' and new.status is distinct from old.status then
    raise exception 'Transaksi yang sudah diputuskan tidak dapat diubah statusnya.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists treasury_transactions_protect
  on public.treasury_transactions;
create trigger treasury_transactions_protect
before update on public.treasury_transactions
for each row execute function public.protect_treasury_transaction();

create or replace function public.prevent_treasury_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'Riwayat transaksi keuangan tidak dapat dihapus.'
    using errcode = '42501';
end;
$$;

drop trigger if exists treasury_transactions_block_delete
  on public.treasury_transactions;
create trigger treasury_transactions_block_delete
before delete on public.treasury_transactions
for each row execute function public.prevent_treasury_delete();

drop trigger if exists treasury_transactions_block_truncate
  on public.treasury_transactions;
create trigger treasury_transactions_block_truncate
before truncate on public.treasury_transactions
for each statement execute function public.prevent_treasury_delete();

-- ------------------------------------------------------------
-- Ringkasan saldo per akun
-- ------------------------------------------------------------
drop view if exists public.treasury_overview;
create view public.treasury_overview
with (security_invoker = true) as
select
  a.id,
  a.code,
  a.name,
  a.description,
  a.sort_order,
  coalesce(sum(
    case
      when t.status = 'disetujui' and t.type in ('masuk', 'setoran') then t.amount
      when t.status = 'disetujui' and t.type in ('keluar', 'penarikan') then -t.amount
      else 0
    end
  ), 0)::numeric(14, 2) as balance,
  coalesce(sum(
    case
      when t.status = 'disetujui' and t.type in ('masuk', 'setoran') then t.amount
      else 0
    end
  ), 0)::numeric(14, 2) as total_masuk,
  coalesce(sum(
    case
      when t.status = 'disetujui' and t.type in ('keluar', 'penarikan') then t.amount
      else 0
    end
  ), 0)::numeric(14, 2) as total_keluar,
  count(*) filter (where t.status = 'menunggu')::integer as pending_count
from public.treasury_accounts a
left join public.treasury_transactions t on t.account_id = a.id
group by a.id;

revoke all on public.treasury_overview from public, anon;
grant select on public.treasury_overview to authenticated, service_role;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.treasury_accounts enable row level security;
alter table public.treasury_transactions enable row level security;

revoke all on public.treasury_accounts from anon;
revoke all on public.treasury_transactions from anon;

grant select on public.treasury_accounts to authenticated;
grant select on public.treasury_transactions to authenticated;

grant all privileges on public.treasury_accounts to service_role;
grant all privileges on public.treasury_transactions to service_role;

drop policy if exists "treasury_accounts_select" on public.treasury_accounts;
create policy "treasury_accounts_select"
on public.treasury_accounts for select
to authenticated
using (public.has_permission('treasury.read'));

drop policy if exists "treasury_transactions_select" on public.treasury_transactions;
create policy "treasury_transactions_select"
on public.treasury_transactions for select
to authenticated
using (public.has_permission('treasury.read'));

-- Tanpa policy INSERT/UPDATE/DELETE: penulisan hanya lewat RPC 0013.

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001200_treasury.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001300_treasury_rpc.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 4 (Treasury)
-- 0013: RPC atomik keuangan
-- ============================================================

-- ------------------------------------------------------------
-- record_treasury_transaction
-- Pemasukan, pengeluaran, dan setoran langsung disetujui.
-- ------------------------------------------------------------
create or replace function public.record_treasury_transaction(
  p_account_id uuid,
  p_type public.treasury_transaction_type,
  p_amount numeric,
  p_description text,
  p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_description text := btrim(coalesce(p_description, ''));
  v_account public.treasury_accounts;
  v_balance numeric(14, 2);
  v_id uuid;
begin
  if v_actor is null or not public.has_permission('treasury.write') then
    raise exception 'Kamu tidak memiliki izin mencatat transaksi keuangan.'
      using errcode = '42501';
  end if;

  if p_type = 'penarikan' then
    raise exception 'Penarikan harus diajukan lewat menu Ajukan Penarikan.'
      using errcode = '22023';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_amount > 99999999999 then
    raise exception 'Nominal melebihi batas wajar.'
      using errcode = '22023';
  end if;

  if char_length(v_description) < 3 then
    raise exception 'Keterangan transaksi wajib diisi minimal 3 karakter.'
      using errcode = '22023';
  end if;

  select * into v_account
  from public.treasury_accounts
  where id = p_account_id
  for update;

  if not found then
    raise exception 'Akun saldo tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_type = 'keluar' then
    v_balance := public.treasury_balance(p_account_id);

    if v_balance < p_amount then
      raise exception 'Saldo % tidak mencukupi: tersedia %, diminta %.',
        v_account.name, v_balance, p_amount
        using errcode = '23514';
    end if;
  end if;

  insert into public.treasury_transactions (
    account_id, type, status, amount, description, reference,
    created_by, decided_by, decided_at
  )
  values (
    p_account_id, p_type, 'disetujui', p_amount, v_description,
    nullif(btrim(coalesce(p_reference, '')), ''),
    v_actor, v_actor, now()
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'treasury.' || p_type::text,
    'treasury_transactions',
    v_id,
    null,
    jsonb_build_object(
      'account', v_account.code::text,
      'type', p_type::text,
      'amount', p_amount,
      'balance_after', public.treasury_balance(p_account_id),
      'description', v_description
    )
  );

  return v_id;
end;
$$;

revoke all on function public.record_treasury_transaction(
  uuid, public.treasury_transaction_type, numeric, text, text
) from public, anon;
grant execute on function public.record_treasury_transaction(
  uuid, public.treasury_transaction_type, numeric, text, text
) to authenticated;

-- ------------------------------------------------------------
-- request_withdrawal — pengajuan penarikan (menunggu Oyabun)
-- ------------------------------------------------------------
create or replace function public.request_withdrawal(
  p_account_id uuid,
  p_amount numeric,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_description text := btrim(coalesce(p_description, ''));
  v_account public.treasury_accounts;
  v_balance numeric(14, 2);
  v_id uuid;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengajukan penarikan.'
      using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if char_length(v_description) < 3 then
    raise exception 'Keperluan penarikan wajib diisi minimal 3 karakter.'
      using errcode = '22023';
  end if;

  select * into v_account
  from public.treasury_accounts
  where id = p_account_id;

  if not found then
    raise exception 'Akun saldo tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  v_balance := public.treasury_balance(p_account_id);

  if v_balance < p_amount then
    raise exception 'Saldo % tidak mencukupi: tersedia %, diminta %.',
      v_account.name, v_balance, p_amount
      using errcode = '23514';
  end if;

  insert into public.treasury_transactions (
    account_id, type, status, amount, description, created_by
  )
  values (p_account_id, 'penarikan', 'menunggu', p_amount, v_description, v_actor)
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'treasury.penarikan_request',
    'treasury_transactions',
    v_id,
    null,
    jsonb_build_object(
      'account', v_account.code::text,
      'amount', p_amount,
      'status', 'menunggu',
      'description', v_description
    )
  );

  return v_id;
end;
$$;

revoke all on function public.request_withdrawal(uuid, numeric, text)
  from public, anon;
grant execute on function public.request_withdrawal(uuid, numeric, text)
  to authenticated;

-- ------------------------------------------------------------
-- decide_withdrawal — hanya Oyabun
-- ------------------------------------------------------------
create or replace function public.decide_withdrawal(
  p_transaction_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_trx public.treasury_transactions;
  v_account public.treasury_accounts;
  v_balance numeric(14, 2);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.is_oyabun() then
    raise exception 'Hanya Oyabun yang dapat menyetujui atau menolak penarikan.'
      using errcode = '42501';
  end if;

  select * into v_trx
  from public.treasury_transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception 'Pengajuan penarikan tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_trx.type <> 'penarikan' then
    raise exception 'Transaksi ini bukan pengajuan penarikan.'
      using errcode = '22023';
  end if;

  if v_trx.status <> 'menunggu' then
    raise exception 'Pengajuan ini sudah diputuskan sebelumnya.'
      using errcode = '22023';
  end if;

  select * into v_account
  from public.treasury_accounts
  where id = v_trx.account_id;

  v_before := to_jsonb(v_trx);

  if p_approve then
    v_balance := public.treasury_balance(v_trx.account_id);

    if v_balance < v_trx.amount then
      raise exception 'Saldo % tidak mencukupi: tersedia %, diminta %.',
        v_account.name, v_balance, v_trx.amount
        using errcode = '23514';
    end if;

    update public.treasury_transactions
    set status = 'disetujui',
        decided_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_transaction_id;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.treasury_transactions
    set status = 'ditolak',
        decided_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_transaction_id;
  end if;

  select to_jsonb(t) into v_after
  from public.treasury_transactions t
  where t.id = p_transaction_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case
      when p_approve then 'treasury.penarikan_approve'
      else 'treasury.penarikan_reject'
    end,
    'treasury_transactions',
    p_transaction_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_withdrawal(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_withdrawal(uuid, boolean, text)
  to authenticated;

-- ------------------------------------------------------------
-- cancel_withdrawal — pemilik membatalkan pengajuan
-- ------------------------------------------------------------
create or replace function public.cancel_withdrawal(p_transaction_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_trx public.treasury_transactions;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_trx
  from public.treasury_transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception 'Pengajuan penarikan tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_trx.type <> 'penarikan' then
    raise exception 'Transaksi ini bukan pengajuan penarikan.'
      using errcode = '22023';
  end if;

  if v_trx.created_by <> v_actor and not public.is_oyabun() then
    raise exception 'Hanya pengaju atau Oyabun yang dapat membatalkan penarikan.'
      using errcode = '42501';
  end if;

  if v_trx.status <> 'menunggu' then
    raise exception 'Hanya pengajuan yang masih menunggu dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_trx);

  update public.treasury_transactions
  set status = 'ditolak',
      decided_by = v_actor,
      decided_at = now(),
      rejection_reason = 'Dibatalkan oleh pengaju.'
  where id = p_transaction_id;

  select to_jsonb(t) into v_after
  from public.treasury_transactions t
  where t.id = p_transaction_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'treasury.penarikan_cancel',
    'treasury_transactions',
    p_transaction_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.cancel_withdrawal(uuid) from public, anon;
grant execute on function public.cancel_withdrawal(uuid) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001300_treasury_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001400_deposits.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 5 (Setoran Wajib & Payroll)
-- 0014: Aturan setoran, setoran, payroll, dan RLS
-- ============================================================

do $$
begin
  create type public.deposit_period as enum ('harian', 'mingguan');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.deposit_status as enum ('menunggu', 'diverifikasi', 'ditolak');
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Batas periode setoran (zona waktu Jakarta)
-- ------------------------------------------------------------
create or replace function public.deposit_period_bounds(
  p_period public.deposit_period,
  p_reference date default null
)
returns table (period_start date, period_end date)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_date date := coalesce(p_reference, (now() at time zone 'Asia/Jakarta')::date);
begin
  if p_period = 'harian' then
    period_start := v_date;
    period_end := v_date;
  else
    period_start := v_date - (extract(isodow from v_date)::int - 1);
    period_end := period_start + 6;
  end if;

  return next;
end;
$$;

revoke all on function public.deposit_period_bounds(public.deposit_period, date)
  from public, anon;
grant execute on function public.deposit_period_bounds(public.deposit_period, date)
  to authenticated;

-- ------------------------------------------------------------
-- Aturan setoran wajib: satu aturan per barang
-- ------------------------------------------------------------
create table if not exists public.deposit_rules (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null unique
    references public.items (id) on delete cascade,
  target_quantity integer not null check (target_quantity > 0),
  period public.deposit_period not null default 'mingguan',
  is_active boolean not null default true,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists deposit_rules_active_idx
  on public.deposit_rules (is_active);

drop trigger if exists deposit_rules_set_updated_at on public.deposit_rules;
create trigger deposit_rules_set_updated_at
before update on public.deposit_rules
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Setoran anggota
-- unit_price = snapshot harga setor saat setoran dibuat
-- ------------------------------------------------------------
create table if not exists public.deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  item_id uuid not null references public.items (id) on delete restrict,
  rule_id uuid references public.deposit_rules (id) on delete set null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  value numeric(14, 2) not null check (value >= 0),
  status public.deposit_status not null default 'menunggu',
  period_start date not null,
  period_end date not null,
  note text,
  verified_by uuid,
  verified_at timestamptz,
  rejection_reason text,
  payroll_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists deposits_user_idx
  on public.deposits (user_id, created_at desc);

create index if not exists deposits_status_idx
  on public.deposits (status, created_at desc);

create index if not exists deposits_period_idx
  on public.deposits (user_id, item_id, period_start desc);

create index if not exists deposits_payroll_idx
  on public.deposits (payroll_id)
  where payroll_id is not null;

drop trigger if exists deposits_set_updated_at on public.deposits;
create trigger deposits_set_updated_at
before update on public.deposits
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Payroll (pembayaran pendapatan anggota)
-- ------------------------------------------------------------
create table if not exists public.payrolls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  total_amount numeric(14, 2) not null check (total_amount >= 0),
  deposit_count integer not null check (deposit_count > 0),
  paid_by uuid,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists payrolls_user_idx
  on public.payrolls (user_id, created_at desc);

alter table public.deposits
  drop constraint if exists deposits_payroll_fk;
alter table public.deposits
  add constraint deposits_payroll_fk
  foreign key (payroll_id) references public.payrolls (id) on delete set null;

-- ------------------------------------------------------------
-- Guard: setoran terkunci setelah diverifikasi/dibayar
-- ------------------------------------------------------------
create or replace function public.protect_deposit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.item_id is distinct from old.item_id
     or new.quantity is distinct from old.quantity
     or new.unit_price is distinct from old.unit_price
     or new.value is distinct from old.value
     or new.period_start is distinct from old.period_start
     or new.period_end is distinct from old.period_end
     or new.created_at is distinct from old.created_at then
    raise exception 'Data setoran tidak boleh diubah setelah dikirim.'
      using errcode = '42501';
  end if;

  if old.status <> 'menunggu' and new.status is distinct from old.status then
    raise exception 'Setoran yang sudah diputuskan tidak dapat diubah statusnya.'
      using errcode = '42501';
  end if;

  if old.payroll_id is not null and new.payroll_id is distinct from old.payroll_id then
    raise exception 'Setoran yang sudah dibayar terkunci.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists deposits_protect on public.deposits;
create trigger deposits_protect
before update on public.deposits
for each row execute function public.protect_deposit();

create or replace function public.prevent_deposit_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'Riwayat setoran tidak dapat dihapus.'
    using errcode = '42501';
end;
$$;

drop trigger if exists deposits_block_delete on public.deposits;
create trigger deposits_block_delete
before delete on public.deposits
for each row execute function public.prevent_deposit_delete();

drop trigger if exists deposits_block_truncate on public.deposits;
create trigger deposits_block_truncate
before truncate on public.deposits
for each statement execute function public.prevent_deposit_delete();

-- ------------------------------------------------------------
-- Saldo pendapatan belum dibayar per anggota
-- ------------------------------------------------------------
create or replace function public.unpaid_earnings(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(d.value), 0)::numeric(14, 2)
  from public.deposits d
  where d.user_id = p_user_id
    and d.status = 'diverifikasi'
    and d.payroll_id is null;
$$;

revoke all on function public.unpaid_earnings(uuid) from public, anon;
grant execute on function public.unpaid_earnings(uuid) to authenticated;

-- ------------------------------------------------------------
-- Ringkasan pendapatan per anggota
-- View berjalan sebagai owner agar pengelola bisa melihat rekap
-- semua anggota; baris dibatasi untuk anggota biasa.
-- ------------------------------------------------------------
drop view if exists public.earnings_overview;
create view public.earnings_overview
with (security_invoker = false) as
select
  p.id as user_id,
  p.ic_name,
  p.username,
  coalesce(sum(
    case when d.status = 'diverifikasi' and d.payroll_id is null then d.value else 0 end
  ), 0)::numeric(14, 2) as unpaid_amount,
  count(*) filter (where d.status = 'diverifikasi' and d.payroll_id is null)::integer
    as unpaid_count,
  coalesce(sum(
    case when d.payroll_id is not null then d.value else 0 end
  ), 0)::numeric(14, 2) as paid_amount,
  count(*) filter (where d.status = 'menunggu')::integer as pending_count
from public.profiles p
left join public.deposits d on d.user_id = p.id
where p.status = 'active'
  and (
    public.has_permission('payroll.pay')
    or p.id = (select auth.uid())
  )
group by p.id;

revoke all on public.earnings_overview from public, anon;
grant select on public.earnings_overview to authenticated, service_role;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.deposit_rules enable row level security;
alter table public.deposits enable row level security;
alter table public.payrolls enable row level security;

revoke all on public.deposit_rules from anon;
revoke all on public.deposits from anon;
revoke all on public.payrolls from anon;

grant select on public.deposit_rules to authenticated;
grant select on public.deposits to authenticated;
grant select on public.payrolls to authenticated;

grant all privileges on public.deposit_rules to service_role;
grant all privileges on public.deposits to service_role;
grant all privileges on public.payrolls to service_role;

drop policy if exists "deposit_rules_select_active" on public.deposit_rules;
create policy "deposit_rules_select_active"
on public.deposit_rules for select
to authenticated
using (public.is_active_member());

drop policy if exists "deposits_select_own" on public.deposits;
create policy "deposits_select_own"
on public.deposits for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "deposits_select_review" on public.deposits;
create policy "deposits_select_review"
on public.deposits for select
to authenticated
using (public.has_permission('deposits.review'));

drop policy if exists "payrolls_select_own" on public.payrolls;
create policy "payrolls_select_own"
on public.payrolls for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "payrolls_select_pay" on public.payrolls;
create policy "payrolls_select_pay"
on public.payrolls for select
to authenticated
using (public.has_permission('payroll.pay'));

-- Tanpa policy INSERT/UPDATE/DELETE: semua penulisan lewat RPC 0015.

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001400_deposits.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001500_deposits_rpc.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 5
-- 0015: RPC atomik setoran dan payroll
-- ============================================================

-- ------------------------------------------------------------
-- save_deposit_rule — tetapkan barang wajib setor
-- ------------------------------------------------------------
create or replace function public.save_deposit_rule(
  p_item_id uuid,
  p_target_quantity integer,
  p_period public.deposit_period,
  p_is_active boolean default true,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
  v_item_name text;
begin
  if v_actor is null or not public.has_permission('deposits.rules') then
    raise exception 'Kamu tidak memiliki izin mengatur aturan setoran.'
      using errcode = '42501';
  end if;

  if p_target_quantity is null or p_target_quantity <= 0 then
    raise exception 'Target setoran harus lebih dari nol.'
      using errcode = '22023';
  end if;

  select i.name into v_item_name
  from public.items i
  where i.id = p_item_id;

  if v_item_name is null then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  select to_jsonb(r) into v_before
  from public.deposit_rules r
  where r.item_id = p_item_id
  for update;

  insert into public.deposit_rules (
    item_id, target_quantity, period, is_active, note, created_by
  )
  values (
    p_item_id,
    p_target_quantity,
    coalesce(p_period, 'mingguan'),
    coalesce(p_is_active, true),
    nullif(btrim(coalesce(p_note, '')), ''),
    v_actor
  )
  on conflict (item_id) do update
  set target_quantity = excluded.target_quantity,
      period = excluded.period,
      is_active = excluded.is_active,
      note = excluded.note
  returning id into v_id;

  select to_jsonb(r) into v_after
  from public.deposit_rules r
  where r.id = v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when v_before is null then 'deposit_rule.create' else 'deposit_rule.update' end,
    'deposit_rules',
    v_id,
    v_before,
    v_after
  );

  return v_id;
end;
$$;

revoke all on function public.save_deposit_rule(
  uuid, integer, public.deposit_period, boolean, text
) from public, anon;
grant execute on function public.save_deposit_rule(
  uuid, integer, public.deposit_period, boolean, text
) to authenticated;

-- ------------------------------------------------------------
-- delete_deposit_rule
-- ------------------------------------------------------------
create or replace function public.delete_deposit_rule(p_rule_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.rules') then
    raise exception 'Kamu tidak memiliki izin mengatur aturan setoran.'
      using errcode = '42501';
  end if;

  select to_jsonb(r) into v_before
  from public.deposit_rules r
  where r.id = p_rule_id
  for update;

  if v_before is null then
    raise exception 'Aturan setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  delete from public.deposit_rules where id = p_rule_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'deposit_rule.delete', 'deposit_rules', p_rule_id, v_before, null);
end;
$$;

revoke all on function public.delete_deposit_rule(uuid) from public, anon;
grant execute on function public.delete_deposit_rule(uuid) to authenticated;

-- ------------------------------------------------------------
-- submit_deposit — anggota melaporkan setoran
-- ------------------------------------------------------------
create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items;
  v_rule public.deposit_rules;
  v_bounds record;
  v_value numeric(14, 2);
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim setoran.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah setoran harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 9999 then
    raise exception 'Jumlah setoran melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id;

  if not found then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if not found then
    raise exception 'Barang ini tidak termasuk daftar wajib setor.'
      using errcode = '22023';
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga setor "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_rule.period, null);

  v_value := round(v_item.deposit_price * p_quantity, 2);

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note
  )
  values (
    v_actor, p_item_id, v_rule.id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_id,
    null,
    jsonb_build_object(
      'item', v_item.name,
      'quantity', p_quantity,
      'value', v_value,
      'period', v_rule.period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu'
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text) from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text) to authenticated;

-- ------------------------------------------------------------
-- verify_deposit — menambah stok dan nilai pendapatan
-- ------------------------------------------------------------
create or replace function public.verify_deposit(
  p_deposit_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deposit public.deposits;
  v_item_name text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.review') then
    raise exception 'Kamu tidak memiliki izin memverifikasi setoran.'
      using errcode = '42501';
  end if;

  select * into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'Setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deposit.status <> 'menunggu' then
    raise exception 'Setoran ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deposit.user_id = v_actor then
    raise exception 'Tidak dapat memverifikasi setoran sendiri.'
      using errcode = '42501';
  end if;

  select i.name into v_item_name from public.items i where i.id = v_deposit.item_id;

  v_before := to_jsonb(v_deposit);

  if p_approve then
    update public.deposits
    set status = 'diverifikasi',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = null
    where id = p_deposit_id;

    insert into public.stock_movements (
      item_id, movement_type, quantity, reference_id, actor_id, note
    )
    values (
      v_deposit.item_id,
      'setoran',
      v_deposit.quantity,
      p_deposit_id,
      v_actor,
      'Setoran diverifikasi'
    );
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.deposits
    set status = 'ditolak',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deposit_id;
  end if;

  select to_jsonb(d) into v_after
  from public.deposits d
  where d.id = p_deposit_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'deposit.verify' else 'deposit.reject' end,
    'deposits',
    p_deposit_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.verify_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.verify_deposit(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------
-- pay_payroll — tandai pendapatan dibayar dan kunci setorannya
-- ------------------------------------------------------------
create or replace function public.pay_payroll(
  p_user_id uuid,
  p_note text default null,
  p_deposit_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_total numeric(14, 2);
  v_count integer;
  v_payroll_id uuid;
  v_ids uuid[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.has_permission('payroll.pay') then
    raise exception 'Kamu tidak memiliki izin membayar pendapatan.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat membayar pendapatan sendiri.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = p_user_id and p.status = 'active'
  ) then
    raise exception 'Anggota tidak ditemukan atau belum aktif.'
      using errcode = 'P0002';
  end if;

  -- Kunci baris setoran yang akan dibayar, lalu hitung totalnya.
  select array_agg(d.id)
  into v_ids
  from (
    select d.id
    from public.deposits d
    where d.user_id = p_user_id
      and d.status = 'diverifikasi'
      and d.payroll_id is null
      and (p_deposit_ids is null or d.id = any (p_deposit_ids))
    for update
  ) d;

  if v_ids is null then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  select coalesce(sum(d.value), 0)::numeric(14, 2), count(*)::integer
  into v_total, v_count
  from public.deposits d
  where d.id = any (v_ids);

  if v_count = 0 then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  if v_total <= 0 then
    raise exception 'Total pendapatan nol; periksa harga setor barang.'
      using errcode = '22023';
  end if;

  insert into public.payrolls (user_id, total_amount, deposit_count, paid_by, note)
  values (p_user_id, v_total, v_count, v_actor, v_note)
  returning id into v_payroll_id;

  update public.deposits
  set payroll_id = v_payroll_id
  where id = any (v_ids);

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'payroll.pay',
    'payrolls',
    v_payroll_id,
    null,
    jsonb_build_object(
      'user_id', p_user_id,
      'total_amount', v_total,
      'deposit_count', v_count,
      'note', v_note
    )
  );

  return v_payroll_id;
end;
$$;

revoke all on function public.pay_payroll(uuid, text, uuid[]) from public, anon;
grant execute on function public.pay_payroll(uuid, text, uuid[]) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001500_deposits_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001600_deposit_withdraw.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Deposit/Withdraw)
-- 0016: mode jual/setor, tampilan stok pcs, dan penyesuaian RPC
--
-- Aturan bisnis:
--   * Disnaker & Barang Haram hanya untuk setoran. Barang ini tidak
--     dijual di kantor, sehingga sell_price dikosongkan dan tidak
--     dapat diambil lewat order (withdraw).
--   * Prepare, Attachment, dan Alat Rampok/Heist dapat diambil
--     (withdraw) dari brankas.
--   * Brankas menampilkan stok dalam pcs. Untuk barang yang
--     disetor per paket, jumlah pcs dihitung dari isi paket
--     (mis. "100 Pcs" berarti 1 paket = 100 pcs).
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Penanda barang yang dapat dijual/diambil
-- ------------------------------------------------------------
alter table public.items
  add column if not exists is_sellable boolean not null default true;

update public.items i
set is_sellable = false,
    sell_price = null
from public.categories c
where c.id = i.category_id
  and lower(btrim(c.name)) in ('disnaker', 'barang haram');

update public.items i
set is_sellable = true
from public.categories c
where c.id = i.category_id
  and lower(btrim(c.name)) in (
    'prepare', 'attachment', 'alat rampok/heist'
  );

-- ------------------------------------------------------------
-- 2. View stok: tambah is_sellable, isi paket, dan stok pcs
--    Isi paket dibaca dari pack_contents ("100 Pcs" -> 100).
--    Barang tanpa keterangan isi dianggap 1 pcs per satuan.
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  coalesce(r.total, 0)::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0))::integer as available_stock,
  case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end as pack_size,
  (coalesce(m.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as physical_pcs,
  (coalesce(r.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as reserved_pcs,
  ((coalesce(m.total, 0) - coalesce(r.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) <= 0 then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0) * coalesce(i.sell_price, i.deposit_price),
      2
    )
  end as stock_value
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- 3. create_order — hanya barang yang dapat dijual/diambil
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat order.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Order harus berisi minimal satu barang.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu order maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada order tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua order serentak mengambil stok yang sama.
    select
      i.id, i.name, i.unit, i.sell_price, i.currency,
      i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk setoran dan tidak dapat diambil.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    v_subtotal := case
      when v_item.sell_price is null then null
      else round(v_item.sell_price * v_row.quantity, 2)
    end;

    if v_subtotal is not null then
      if v_item.currency = 'kotor' then
        v_total_kotor := v_total_kotor + v_subtotal;
      else
        v_total_bersih := v_total_bersih + v_subtotal;
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_item.sell_price,
      'currency', v_item.currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note
  )
  values (v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note)
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text) from public, anon;
grant execute on function public.create_order(jsonb, text) to authenticated;

-- ------------------------------------------------------------
-- 4. submit_deposit — hanya barang setoran, aturan opsional
--    Setoran tanpa aturan tetap dicatat dan menambah pendapatan,
--    tetapi tidak dihitung ke target periode.
-- ------------------------------------------------------------
create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period := 'mingguan';
  v_bounds record;
  v_value numeric(14, 2);
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim setoran.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah setoran harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 9999 then
    raise exception 'Jumlah setoran melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id;

  if not found then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_item.is_sellable then
    raise exception 'Barang "%" dijual di kantor dan tidak dapat disetor.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if found then
    v_rule_id := v_rule.id;
    v_period := v_rule.period;
  else
    v_rule_id := null;
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga setor "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_period, null);

  v_value := round(v_item.deposit_price * p_quantity, 2);

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_id,
    null,
    jsonb_build_object(
      'item', v_item.name,
      'quantity', p_quantity,
      'value', v_value,
      'period', v_period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu'
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text) from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text) to authenticated;

-- ------------------------------------------------------------
-- 5. save_item — tambah penanda dapat dijual
--    Tanda tangan lama dihapus agar tidak ambigu.
-- ------------------------------------------------------------
drop function if exists public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer
);

create or replace function public.save_item(
  p_id uuid,
  p_category_id uuid,
  p_name text,
  p_subcategory text,
  p_unit public.item_unit,
  p_pack_contents text,
  p_sell_price numeric,
  p_deposit_price numeric,
  p_currency public.currency_kind,
  p_min_stock integer,
  p_description text,
  p_requires_deposit boolean,
  p_is_active boolean,
  p_sort_order integer,
  p_is_sellable boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah barang.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Nama barang harus 2 sampai 80 karakter.'
      using errcode = '22023';
  end if;

  if not exists (select 1 from public.categories c where c.id = p_category_id) then
    raise exception 'Kategori tidak valid.'
      using errcode = '22023';
  end if;

  if p_sell_price is not null and p_sell_price < 0 then
    raise exception 'Harga jual tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_deposit_price is not null and p_deposit_price < 0 then
    raise exception 'Harga setor tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_min_stock is not null and p_min_stock < 0 then
    raise exception 'Ambang stok minimum tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.items (
      category_id, name, subcategory, unit, pack_contents,
      sell_price, deposit_price, currency, min_stock,
      description, requires_deposit, is_active, sort_order, is_sellable
    )
    values (
      p_category_id,
      v_name,
      nullif(btrim(coalesce(p_subcategory, '')), ''),
      coalesce(p_unit, 'pcs'),
      nullif(btrim(coalesce(p_pack_contents, '')), ''),
      p_sell_price,
      p_deposit_price,
      coalesce(p_currency, 'bersih'),
      coalesce(p_min_stock, 0),
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_requires_deposit, false),
      coalesce(p_is_active, true),
      coalesce(p_sort_order, 0),
      coalesce(p_is_sellable, true)
    )
    returning id into v_id;

    select to_jsonb(i) into v_after from public.items i where i.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'item.create', 'items', v_id, null, v_after);
  else
    select to_jsonb(i) into v_before
    from public.items i
    where i.id = p_id
    for update;

    if v_before is null then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.items
    set category_id = p_category_id,
        name = v_name,
        subcategory = nullif(btrim(coalesce(p_subcategory, '')), ''),
        unit = coalesce(p_unit, unit),
        pack_contents = nullif(btrim(coalesce(p_pack_contents, '')), ''),
        sell_price = p_sell_price,
        deposit_price = p_deposit_price,
        currency = coalesce(p_currency, currency),
        min_stock = coalesce(p_min_stock, min_stock),
        description = nullif(btrim(coalesce(p_description, '')), ''),
        requires_deposit = coalesce(p_requires_deposit, requires_deposit),
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        is_sellable = coalesce(p_is_sellable, is_sellable)
    where id = p_id;

    select to_jsonb(i) into v_after from public.items i where i.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'item.update', 'items', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Barang dengan nama tersebut sudah ada di kategori ini.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) from public, anon;
grant execute on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001600_deposit_withdraw.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001700_item_images.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Ikon Barang)
-- 0017: mengisi image_path setiap barang dari
-- public/images/item-inventory.
--
-- Hanya mengisi yang masih kosong, sehingga ikon yang sudah
-- diubah manual tidak tertimpa saat migrasi dijalankan ulang.
-- Barang yang belum punya berkas gambar dibiarkan kosong dan
-- ditampilkan dengan ikon kategori di antarmuka.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    -- Disnaker
    ('Bulu Ayam', 'bulu-ayam.webp'),
    ('Kain', 'kain.webp'),
    ('Baju', 'baju.webp'),
    ('Paketan Tambang', 'batu.webp'),
    ('Alumunium powder', 'alumunium-powder.webp'),
    ('Iron powder', 'iron-powder.webp'),
    ('Metalscrap', 'metalscrap.webp'),
    ('Alumunium', 'alumunium.webp'),
    ('Berlian', 'berlian.webp'),
    ('Kaca', 'kaca.webp'),
    ('Botol', 'botol.webp'),
    ('Plastik', 'plastic.webp'),
    ('Karet', 'karet.webp'),
    ('Karung', 'karung.webp'),
    ('Baja', 'baja.webp'),
    ('Kayu Kemasan', 'kayu-kemasan.webp'),
    ('Kulit Babi', 'kulit-babi.webp'),
    ('Kulit Rusa', 'kulit-rusa.webp'),

    -- Barang Haram
    ('Bibit jamur', 'bibit-jamur.webp'),
    ('Jamur Mentah', 'jamur.webp'),
    ('Paketan Jamur', 'jamur.webp'),
    ('Bibit Borax', 'borax.webp'),
    ('Borax Mentah', 'borax.webp'),
    ('Paketan Borax', 'borax.webp'),
    ('Kulit Jadi', 'kulit.webp'),
    ('Kulit Singa Mentah', 'kulit-singa.webp'),
    ('Rolex', 'rolex.webp'),

    -- Prepare
    ('PYTHON', 'weapon_revolver_mk2.webp'),
    ('SMG MK2', 'weapon_smg_mk2.webp'),
    ('COMBAT', 'weapon_combatpistol.webp'),
    ('Medium Armor', 'medium-armor.webp'),
    ('Small Armor', 'small-armor.webp'),
    ('Light Armor', 'light-armor.webp'),
    ('Peluru .44 Magnum', '44magnum-ammo.webp'),
    ('Peluru 9mm', '9mm-ammo.webp'),

    -- Alat Rampok/Heist
    ('Thermite', 'thermite.webp'),
    ('USB Virus', 'usb-virus.webp'),
    ('Alat Peretas', 'alat-peretas.webp'),
    ('Lockpick', 'lockpick.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name))
  and (i.image_path is null or btrim(i.image_path) = '');

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001700_item_images.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001800_prepare_weapons.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Katalog Prepare)
-- 0018: tambah WM Pistol, DA Revolver, dan Mini SMG ke Prepare
--
-- Ketiganya perlengkapan senjata, jadi ikut kategori Prepare dan
-- dapat diambil dari brankas (is_sellable = true). Harga jual
-- sengaja dikosongkan karena PRD tidak menyebutkan harganya;
-- Waka mengisi lewat Kelola Barang.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, min_stock, image_path,
  description, requires_deposit, is_sellable, is_active, sort_order
)
select
  c.id,
  d.name,
  'Senjata',
  'pcs'::public.item_unit,
  null,
  null,
  null,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  null,
  false,
  true,
  true,
  d.sort_order
from (
  values
    ('WM Pistol', '/images/item-inventory/wm-pistol.webp', 4),
    ('DA Revolver', '/images/item-inventory/weapon_da.webp', 5),
    ('Mini SMG', '/images/item-inventory/weapon_minismg.webp', 6)
) as d (name, image_path, sort_order)
join public.categories c on lower(btrim(c.name)) = 'prepare'
where not exists (
  -- Cek nama secara global: barang yang sudah dipindah kategori
  -- tidak boleh di-seed ulang sebagai duplikat.
  select 1
  from public.items i
  where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- Rapikan urutan Prepare: senjata dulu, lalu armor, lalu amunisi.
-- ------------------------------------------------------------
update public.items
set subcategory = 'Senjata',
    sort_order = case name
      when 'PYTHON' then 1
      when 'SMG MK2' then 2
      when 'COMBAT' then 3
      when 'WM Pistol' then 4
      when 'DA Revolver' then 5
      when 'Mini SMG' then 6
      else sort_order
    end
where name in (
  'PYTHON', 'SMG MK2', 'COMBAT', 'WM Pistol', 'DA Revolver', 'Mini SMG'
);

update public.items
set subcategory = 'Armor',
    sort_order = case name
      when 'Medium Armor' then 7
      when 'Small Armor' then 8
      when 'Light Armor' then 9
      else sort_order
    end
where name in ('Medium Armor', 'Small Armor', 'Light Armor');

update public.items
set subcategory = 'Amunisi',
    sort_order = case name
      when 'Peluru .50 BMG' then 10
      when 'Peluru 7.62x39' then 11
      when 'Peluru .44 Magnum' then 12
      when 'Peluru 9mm' then 13
      when 'Peluru .22 Long Rifle' then 14
      else sort_order
    end
where name in (
  'Peluru .50 BMG',
  'Peluru 7.62x39',
  'Peluru .44 Magnum',
  'Peluru 9mm',
  'Peluru .22 Long Rifle'
);

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001800_prepare_weapons.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210001900_prepare_heavy_weapons.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Katalog Prepare)
-- 0019: tambah Heavy Sniper MK2 dan Assault Rifle MK2 ke Prepare
--
-- Keduanya perlengkapan senjata, jadi ikut kategori Prepare dan
-- dapat diambil dari brankas (is_sellable = true). Harga jual
-- sengaja dikosongkan karena PRD tidak menyebutkan harganya;
-- Waka mengisi lewat Kelola Barang.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, min_stock, image_path,
  description, requires_deposit, is_sellable, is_active, sort_order
)
select
  c.id,
  d.name,
  'Senjata',
  'pcs'::public.item_unit,
  null,
  null,
  null,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  null,
  false,
  true,
  true,
  d.sort_order
from (
  values
    ('Heavy Sniper MK2', '/images/item-inventory/weapon_heavysniper_mk2.webp', 7),
    ('Assault Rifle MK2', '/images/item-inventory/weapon_assaultrifle_mk2.webp', 8)
) as d (name, image_path, sort_order)
join public.categories c on lower(btrim(c.name)) = 'prepare'
where not exists (
  -- Cek nama secara global: barang yang sudah dipindah kategori
  -- tidak boleh di-seed ulang sebagai duplikat.
  select 1
  from public.items i
  where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- Rapikan urutan Prepare: senjata dulu, lalu armor, lalu amunisi.
-- ------------------------------------------------------------
update public.items
set subcategory = 'Senjata',
    sort_order = case name
      when 'PYTHON' then 1
      when 'SMG MK2' then 2
      when 'COMBAT' then 3
      when 'WM Pistol' then 4
      when 'DA Revolver' then 5
      when 'Mini SMG' then 6
      when 'Heavy Sniper MK2' then 7
      when 'Assault Rifle MK2' then 8
      else sort_order
    end
where name in (
  'PYTHON', 'SMG MK2', 'COMBAT', 'WM Pistol', 'DA Revolver', 'Mini SMG',
  'Heavy Sniper MK2', 'Assault Rifle MK2'
);

update public.items
set subcategory = 'Armor',
    sort_order = case name
      when 'Medium Armor' then 9
      when 'Small Armor' then 10
      when 'Light Armor' then 11
      else sort_order
    end
where name in ('Medium Armor', 'Small Armor', 'Light Armor');

update public.items
set subcategory = 'Amunisi',
    sort_order = case name
      when 'Peluru .50 BMG' then 12
      when 'Peluru 7.62x39' then 13
      when 'Peluru .44 Magnum' then 14
      when 'Peluru 9mm' then 15
      when 'Peluru .22 Long Rifle' then 16
      else sort_order
    end
where name in (
  'Peluru .50 BMG',
  'Peluru 7.62x39',
  'Peluru .44 Magnum',
  'Peluru 9mm',
  'Peluru .22 Long Rifle'
);

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210001900_prepare_heavy_weapons.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002000_proofs.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Deposit/Withdraw banyak barang)
-- 0020: bukti screenshot, catatan batch, dan RPC deposit massal
--
-- Perubahan:
-- 1. deposits.batch_id  — satu kiriman berisi beberapa barang.
-- 2. deposits.proof_path / orders.proof_path — jalur screenshot bukti.
-- 3. submit_deposits()  — deposit beberapa barang sekaligus.
-- 4. create_order()     — menerima jalur bukti (withdraw multi barang
--    sudah didukung sejak awal lewat order_items).
-- 5. Bucket storage "bukti" + policy agar anggota hanya menulis ke
--    foldernya sendiri, sedangkan seluruh anggota aktif dapat membaca.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom baru
-- ------------------------------------------------------------
alter table public.deposits
  add column if not exists batch_id uuid;
alter table public.deposits
  add column if not exists proof_path text;
alter table public.orders
  add column if not exists proof_path text;

create index if not exists deposits_batch_idx
  on public.deposits (batch_id)
  where batch_id is not null;

-- ------------------------------------------------------------
-- 2. submit_deposits — deposit beberapa barang dalam satu kiriman
--    Semua baris memakai batch_id, catatan, dan bukti yang sama.
-- ------------------------------------------------------------
create or replace function public.submit_deposits(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_batch uuid := gen_random_uuid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_row record;
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period;
  v_bounds record;
  v_value numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-deposit.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu deposit maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  -- Bukti harus berada di folder milik pengunggah.
  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada deposit tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua kiriman serentak diproses berurutan.
    select * into v_item
    from public.items
    where id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if v_item.is_sellable then
      raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_rule
    from public.deposit_rules
    where item_id = v_row.item_id
      and is_active;

    if found then
      v_rule_id := v_rule.id;
      v_period := v_rule.period;
    else
      v_rule_id := null;
      v_period := 'mingguan';
    end if;

    if v_item.deposit_price is null then
      raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_bounds
    from public.deposit_period_bounds(v_period, null);

    v_value := round(v_item.deposit_price * v_row.quantity, 2);

    insert into public.deposits (
      user_id, item_id, rule_id, quantity, unit_price, value,
      status, period_start, period_end, note, batch_id, proof_path
    )
    values (
      v_actor, v_row.item_id, v_rule_id, v_row.quantity,
      v_item.deposit_price, v_value, 'menunggu',
      v_bounds.period_start, v_bounds.period_end,
      v_note, v_batch, v_proof
    );

    v_lines := v_lines || jsonb_build_object(
      'item', v_item.name,
      'quantity', v_row.quantity,
      'value', v_value
    );
  end loop;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_batch,
    null,
    jsonb_build_object(
      'batch_id', v_batch,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null,
      'status', 'menunggu'
    )
  );

  return v_batch;
end;
$$;

revoke all on function public.submit_deposits(jsonb, text, text) from public, anon;
grant execute on function public.submit_deposits(jsonb, text, text) to authenticated;

-- ------------------------------------------------------------
-- 3. submit_deposit — versi satu barang, dipertahankan untuk
--    kompatibilitas dan kini ikut menyimpan bukti.
-- ------------------------------------------------------------
create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period := 'mingguan';
  v_bounds record;
  v_value numeric(14, 2);
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah deposit harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 9999 then
    raise exception 'Jumlah deposit melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id;

  if not found then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_item.is_sellable then
    raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if found then
    v_rule_id := v_rule.id;
    v_period := v_rule.period;
  else
    v_rule_id := null;
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_period, null);

  v_value := round(v_item.deposit_price * p_quantity, 2);

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_id,
    null,
    jsonb_build_object(
      'item', v_item.name,
      'quantity', p_quantity,
      'value', v_value,
      'period', v_period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu'
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text) from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text) to authenticated;

-- ------------------------------------------------------------
-- 4. create_order — tambah jalur bukti
--    Tanda tangan lama dihapus agar tidak ambigu.
-- ------------------------------------------------------------
drop function if exists public.create_order(jsonb, text);

create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.sell_price, i.currency,
      i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    v_subtotal := case
      when v_item.sell_price is null then null
      else round(v_item.sell_price * v_row.quantity, 2)
    end;

    if v_subtotal is not null then
      if v_item.currency = 'kotor' then
        v_total_kotor := v_total_kotor + v_subtotal;
      else
        v_total_bersih := v_total_bersih + v_subtotal;
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_item.sell_price,
      'currency', v_item.currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path
  )
  values (v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof)
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text) from public, anon;
grant execute on function public.create_order(jsonb, text, text) to authenticated;

-- ------------------------------------------------------------
-- 5. Bucket bukti + policy storage
--    Dilewati bila proyek tidak memakai Supabase Storage.
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('bukti', 'bukti', false, 5242880)
    on conflict (id) do update
      set public = false,
          file_size_limit = 5242880;
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'objects'
  ) then
    execute 'drop policy if exists "bukti_insert_own" on storage.objects';
    execute $p$
      create policy "bukti_insert_own"
      on storage.objects for insert
      to authenticated
      with check (
        bucket_id = 'bukti'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    $p$;

    execute 'drop policy if exists "bukti_select_members" on storage.objects';
    execute $p$
      create policy "bukti_select_members"
      on storage.objects for select
      to authenticated
      using (
        bucket_id = 'bukti'
        and public.is_active_member()
      )
    $p$;

    execute 'drop policy if exists "bukti_delete_own" on storage.objects';
    execute $p$
      create policy "bukti_delete_own"
      on storage.objects for delete
      to authenticated
      using (
        bucket_id = 'bukti'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    $p$;
  end if;
end
$$;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002000_proofs.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002100_dual_prices.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Dua harga jual)
-- 0021: harga Uang Putih dan Uang Merah untuk barang withdraw
--
-- Sebelumnya satu barang hanya punya satu harga jual dengan penanda
-- `currency`. Barang Prepare kini dapat dijual dengan salah satu dari
-- dua mata uang dengan harga berbeda, sehingga harga dipisah:
--   * sell_price       = harga Uang Putih (bersih)
--   * sell_price_kotor = harga Uang Merah (kotor)
-- `currency` tetap ada sebagai mata uang bawaan untuk tampilan.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

alter table public.items
  add column if not exists sell_price_kotor numeric(14, 2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'items_sell_price_kotor_non_negative'
  ) then
    alter table public.items
      add constraint items_sell_price_kotor_non_negative
      check (sell_price_kotor is null or sell_price_kotor >= 0);
  end if;
end
$$;

-- ------------------------------------------------------------
-- Harga Uang Merah lama dipindah ke kolom baru.
-- Sebelum migrasi ini, barang ber-currency 'kotor' menyimpan harga
-- Uang Merah di `sell_price`. Setelah dipindah, `sell_price`
-- dikosongkan agar tidak terbaca sebagai harga Uang Putih.
-- ------------------------------------------------------------
update public.items
set sell_price_kotor = sell_price,
    sell_price = null
where currency = 'kotor'
  and sell_price is not null
  and sell_price_kotor is null;

-- ------------------------------------------------------------
-- View stok: tambah sell_price_kotor dan pakai untuk nilai stok
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  coalesce(r.total, 0)::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0))::integer as available_stock,
  case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end as pack_size,
  (coalesce(m.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as physical_pcs,
  (coalesce(r.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as reserved_pcs,
  ((coalesce(m.total, 0) - coalesce(r.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) <= 0 then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- create_order — mata uang per baris
-- Setiap baris boleh memilih 'bersih' (Uang Putih) atau 'kotor'
-- (Uang Merah). Bila tidak dipilih, dipakai harga yang tersedia.
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_subtotal := round(v_price * v_row.quantity, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path
  )
  values (v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof)
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text) from public, anon;
grant execute on function public.create_order(jsonb, text, text) to authenticated;

-- ------------------------------------------------------------
-- save_item — tambah p_sell_price_kotor
-- ------------------------------------------------------------
drop function if exists public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
);

create or replace function public.save_item(
  p_id uuid,
  p_category_id uuid,
  p_name text,
  p_subcategory text,
  p_unit public.item_unit,
  p_pack_contents text,
  p_sell_price numeric,
  p_sell_price_kotor numeric,
  p_deposit_price numeric,
  p_currency public.currency_kind,
  p_min_stock integer,
  p_description text,
  p_requires_deposit boolean,
  p_is_active boolean,
  p_sort_order integer,
  p_is_sellable boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah barang.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Nama barang harus 2 sampai 80 karakter.'
      using errcode = '22023';
  end if;

  if not exists (select 1 from public.categories c where c.id = p_category_id) then
    raise exception 'Kategori tidak valid.'
      using errcode = '22023';
  end if;

  if p_sell_price is not null and p_sell_price < 0 then
    raise exception 'Harga jual tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_sell_price_kotor is not null and p_sell_price_kotor < 0 then
    raise exception 'Harga Uang Merah tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_deposit_price is not null and p_deposit_price < 0 then
    raise exception 'Harga deposit tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_min_stock is not null and p_min_stock < 0 then
    raise exception 'Ambang stok minimum tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.items (
      category_id, name, subcategory, unit, pack_contents,
      sell_price, sell_price_kotor, deposit_price, currency, min_stock,
      description, requires_deposit, is_active, sort_order, is_sellable
    )
    values (
      p_category_id,
      v_name,
      nullif(btrim(coalesce(p_subcategory, '')), ''),
      coalesce(p_unit, 'pcs'),
      nullif(btrim(coalesce(p_pack_contents, '')), ''),
      p_sell_price,
      p_sell_price_kotor,
      p_deposit_price,
      coalesce(p_currency, 'bersih'),
      coalesce(p_min_stock, 0),
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_requires_deposit, false),
      coalesce(p_is_active, true),
      coalesce(p_sort_order, 0),
      coalesce(p_is_sellable, true)
    )
    returning id into v_id;

    select to_jsonb(i) into v_after from public.items i where i.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'item.create', 'items', v_id, null, v_after);
  else
    select to_jsonb(i) into v_before
    from public.items i
    where i.id = p_id
    for update;

    if v_before is null then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.items
    set category_id = p_category_id,
        name = v_name,
        subcategory = nullif(btrim(coalesce(p_subcategory, '')), ''),
        unit = coalesce(p_unit, unit),
        pack_contents = nullif(btrim(coalesce(p_pack_contents, '')), ''),
        sell_price = p_sell_price,
        sell_price_kotor = p_sell_price_kotor,
        deposit_price = p_deposit_price,
        currency = coalesce(p_currency, currency),
        min_stock = coalesce(p_min_stock, min_stock),
        description = nullif(btrim(coalesce(p_description, '')), ''),
        requires_deposit = coalesce(p_requires_deposit, requires_deposit),
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        is_sellable = coalesce(p_is_sellable, is_sellable)
    where id = p_id;

    select to_jsonb(i) into v_after from public.items i where i.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'item.update', 'items', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Barang dengan nama tersebut sudah ada di kategori ini.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) from public, anon;
grant execute on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002100_dual_prices.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002200_order_payment.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Pembayaran withdraw)
-- 0022: status pembayaran (lunas / hutang) pada order
--
-- Anggota memilih cara membayar saat mengirim withdraw:
--   * lunas  = dibayar saat barang diambil
--   * hutang = belum dibayar, dicatat sebagai utang anggota
-- Waka/Oyabun dapat menandai hutang menjadi lunas setelah uang
-- diterima. Jenis uang (putih/merah) tetap disimpan per baris di
-- `order_items.currency_snapshot`.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

do $$
begin
  create type public.order_payment_status as enum ('lunas', 'hutang');
exception
  when duplicate_object then null;
end
$$;

alter table public.orders
  add column if not exists payment_status public.order_payment_status
  not null default 'lunas';

create index if not exists orders_hutang_idx
  on public.orders (payment_status, created_at desc)
  where payment_status = 'hutang';

-- ------------------------------------------------------------
-- create_order — tambah p_payment_status
-- ------------------------------------------------------------
drop function if exists public.create_order(jsonb, text, text);

create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'lunas'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'lunas');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_subtotal := round(v_price * v_row.quantity, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path, payment_status
  )
  values (
    v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof, v_payment
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'payment_status', v_payment,
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text)
  from public, anon;
grant execute on function public.create_order(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- settle_order_payment — tandai hutang menjadi lunas
-- Hanya untuk order yang sudah disetujui/selesai.
-- ------------------------------------------------------------
create or replace function public.settle_order_payment(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order record;
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau order yang dapat menandai pembayaran.'
      using errcode = '42501';
  end if;

  select id, status, payment_status
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.status not in ('disetujui', 'selesai') then
    raise exception 'Pembayaran hanya dapat ditandai lunas setelah order disetujui.'
      using errcode = '22023';
  end if;

  if v_order.payment_status = 'lunas' then
    return;
  end if;

  update public.orders
  set payment_status = 'lunas'
  where id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.payment.settled',
    'orders',
    p_order_id,
    jsonb_build_object('payment_status', 'hutang'),
    jsonb_build_object('payment_status', 'lunas')
  );
end;
$$;

revoke all on function public.settle_order_payment(uuid) from public, anon;
grant execute on function public.settle_order_payment(uuid) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002200_order_payment.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002300_announcements_archives.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 7 (Arsip & Pengumuman)
-- 0023: pengumuman internal dan arsip dokumen organisasi
--
-- Pengumuman:
--   * dibaca seluruh anggota aktif
--   * dibuat/diubah/dihapus pemegang announcements.manage
--   * bisa disematkan (pin) agar tampil paling atas di dashboard
-- Arsip:
--   * metadata dokumen di public.archive_documents
--   * berkas di bucket privat "arsip" (signed URL berbatas waktu)
--   * hanya pemegang archives.manage yang dapat membaca
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Pengumuman
-- ------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  is_pinned boolean not null default false,
  published_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint announcements_title_length
    check (char_length(btrim(title)) between 3 and 120),
  constraint announcements_body_length
    check (char_length(btrim(body)) between 5 and 4000)
);

create index if not exists announcements_published_idx
  on public.announcements (is_pinned desc, published_at desc);

drop trigger if exists announcements_set_updated_at on public.announcements;
create trigger announcements_set_updated_at
before update on public.announcements
for each row execute function public.set_updated_at();

alter table public.announcements enable row level security;

revoke all on public.announcements from anon;
revoke all on public.announcements from authenticated;
grant select on public.announcements to authenticated;
grant all privileges on public.announcements to service_role;

drop policy if exists "announcements_select_members" on public.announcements;
create policy "announcements_select_members"
on public.announcements for select
to authenticated
using (public.is_active_member());

-- ------------------------------------------------------------
-- 2. Arsip dokumen
-- ------------------------------------------------------------
create table if not exists public.archive_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Dokumen',
  description text,
  file_path text not null,
  file_name text not null,
  file_size bigint not null default 0 check (file_size >= 0),
  mime_type text,
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint archive_documents_title_length
    check (char_length(btrim(title)) between 3 and 120),
  constraint archive_documents_category_valid
    check (category in ('Dokumen', 'Peraturan', 'Keuangan', 'Lainnya'))
);

create index if not exists archive_documents_category_idx
  on public.archive_documents (category, created_at desc);

drop trigger if exists archive_documents_set_updated_at on public.archive_documents;
create trigger archive_documents_set_updated_at
before update on public.archive_documents
for each row execute function public.set_updated_at();

alter table public.archive_documents enable row level security;

revoke all on public.archive_documents from anon;
revoke all on public.archive_documents from authenticated;
grant select on public.archive_documents to authenticated;
grant all privileges on public.archive_documents to service_role;

drop policy if exists "archive_documents_select_manage" on public.archive_documents;
create policy "archive_documents_select_manage"
on public.archive_documents for select
to authenticated
using (public.has_permission('archives.manage'));

-- ------------------------------------------------------------
-- 3. RPC pengumuman
-- ------------------------------------------------------------
create or replace function public.save_announcement(
  p_id uuid,
  p_title text,
  p_body text,
  p_pinned boolean default false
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
    insert into public.announcements (title, body, is_pinned, created_by)
    values (v_title, v_body, coalesce(p_pinned, false), v_actor)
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

revoke all on function public.save_announcement(uuid, text, text, boolean)
  from public, anon;
grant execute on function public.save_announcement(uuid, text, text, boolean)
  to authenticated;

create or replace function public.delete_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
begin
  if v_actor is null or not public.has_permission('announcements.manage') then
    raise exception 'Hanya pengelola pengumuman yang dapat menghapus pengumuman.'
      using errcode = '42501';
  end if;

  select to_jsonb(a) into v_before
  from public.announcements a
  where a.id = p_id
  for update;

  if v_before is null then
    raise exception 'Pengumuman tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  delete from public.announcements where id = p_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'announcement.delete', 'announcements', p_id, v_before, null);
end;
$$;

revoke all on function public.delete_announcement(uuid) from public, anon;
grant execute on function public.delete_announcement(uuid) to authenticated;

-- ------------------------------------------------------------
-- 4. RPC arsip
-- ------------------------------------------------------------
create or replace function public.save_archive_document(
  p_id uuid,
  p_title text,
  p_category text,
  p_description text,
  p_file_path text,
  p_file_name text,
  p_file_size bigint,
  p_mime_type text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_category text := coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'Dokumen');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_path text := nullif(btrim(coalesce(p_file_path, '')), '');
  v_name text := nullif(btrim(coalesce(p_file_name, '')), '');
  v_size bigint := coalesce(p_file_size, 0);
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('archives.manage') then
    raise exception 'Hanya pengelola arsip yang dapat menyimpan dokumen.'
      using errcode = '42501';
  end if;

  if char_length(v_title) < 3 or char_length(v_title) > 120 then
    raise exception 'Judul dokumen harus 3 sampai 120 karakter.'
      using errcode = '22023';
  end if;

  if v_category not in ('Dokumen', 'Peraturan', 'Keuangan', 'Lainnya') then
    raise exception 'Kategori arsip tidak dikenal.'
      using errcode = '22023';
  end if;

  if v_size < 0 or v_size > 20971520 then
    raise exception 'Ukuran berkas maksimal 20 MB.'
      using errcode = '22023';
  end if;

  if p_id is null then
    if v_path is null or v_name is null then
      raise exception 'Berkas arsip wajib diunggah.'
        using errcode = '22023';
    end if;

    -- Berkas baru harus berada di folder pengunggah.
    if v_path not like (v_actor::text || '/%') then
      raise exception 'Berkas arsip tidak valid.'
        using errcode = '42501';
    end if;

    insert into public.archive_documents (
      title, category, description, file_path, file_name,
      file_size, mime_type, uploaded_by
    )
    values (
      v_title, v_category, v_description, v_path, v_name,
      v_size, nullif(btrim(coalesce(p_mime_type, '')), ''), v_actor
    )
    returning id into v_id;

    select to_jsonb(d) into v_after
    from public.archive_documents d
    where d.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'archive.upload', 'archive_documents', v_id, null, v_after);
  else
    select to_jsonb(d) into v_before
    from public.archive_documents d
    where d.id = p_id
    for update;

    if v_before is null then
      raise exception 'Dokumen arsip tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.archive_documents
    set title = v_title,
        category = v_category,
        description = v_description,
        file_path = coalesce(v_path, file_path),
        file_name = coalesce(v_name, file_name),
        file_size = case when v_path is null then file_size else v_size end,
        mime_type = case
          when v_path is null then mime_type
          else nullif(btrim(coalesce(p_mime_type, '')), '')
        end
    where id = p_id;

    select to_jsonb(d) into v_after
    from public.archive_documents d
    where d.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'archive.update', 'archive_documents', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_archive_document(
  uuid, text, text, text, text, text, bigint, text
) from public, anon;
grant execute on function public.save_archive_document(
  uuid, text, text, text, text, text, bigint, text
) to authenticated;

create or replace function public.delete_archive_document(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_path text;
begin
  if v_actor is null or not public.has_permission('archives.manage') then
    raise exception 'Hanya pengelola arsip yang dapat menghapus dokumen.'
      using errcode = '42501';
  end if;

  select to_jsonb(d), d.file_path into v_before, v_path
  from public.archive_documents d
  where d.id = p_id
  for update;

  if v_before is null then
    raise exception 'Dokumen arsip tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  delete from public.archive_documents where id = p_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'archive.delete', 'archive_documents', p_id, v_before, null);

  return v_path;
end;
$$;

revoke all on function public.delete_archive_document(uuid) from public, anon;
grant execute on function public.delete_archive_document(uuid) to authenticated;

-- ------------------------------------------------------------
-- 5. Bucket arsip + policy storage
--    Dilewati bila proyek tidak memakai Supabase Storage.
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('arsip', 'arsip', false, 20971520)
    on conflict (id) do update
      set public = false,
          file_size_limit = 20971520;
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'objects'
  ) then
    execute 'drop policy if exists "arsip_insert_manage" on storage.objects';
    execute $p$
      create policy "arsip_insert_manage"
      on storage.objects for insert
      to authenticated
      with check (
        bucket_id = 'arsip'
        and public.has_permission('archives.manage')
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    $p$;

    execute 'drop policy if exists "arsip_select_manage" on storage.objects';
    execute $p$
      create policy "arsip_select_manage"
      on storage.objects for select
      to authenticated
      using (
        bucket_id = 'arsip'
        and public.has_permission('archives.manage')
      )
    $p$;

    execute 'drop policy if exists "arsip_delete_manage" on storage.objects';
    execute $p$
      create policy "arsip_delete_manage"
      on storage.objects for delete
      to authenticated
      using (
        bucket_id = 'arsip'
        and public.has_permission('archives.manage')
      )
    $p$;
  end if;
end
$$;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002300_announcements_archives.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002400_settings.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 8 (Master Data & Pengaturan)
-- 0024: pengaturan organisasi yang benar-benar dipakai UI
--
-- `organization_settings` sudah ada sejak Fase 1 sebagai key-value
-- JSONB, tetapi belum ada jalan resmi untuk menulisnya dan nilainya
-- belum dibaca aplikasi. Migrasi ini menambah RPC penyimpan yang:
--   * hanya untuk pemegang settings.manage (Oyabun),
--   * memvalidasi kunci yang diizinkan beserta panjang nilainya,
--   * menulis audit log `settings.update` berisi before/after.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- Nilai bawaan agar UI selalu punya sesuatu untuk ditampilkan.
-- ------------------------------------------------------------
insert into public.organization_settings (key, value)
values
  ('org_name', to_jsonb('Jigokubara-Gumi'::text)),
  ('org_tagline', to_jsonb('FiveM Kotakita'::text))
on conflict (key) do nothing;

-- ------------------------------------------------------------
-- save_organization_settings
-- Menerima objek JSONB; hanya kunci di bawah yang diterima.
-- ------------------------------------------------------------
create or replace function public.save_organization_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_key text;
  v_raw jsonb;
  v_text text;
  v_allowed text[] := array[
    'org_name', 'org_tagline', 'org_logo_url', 'contact_discord'
  ];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_prev jsonb;
begin
  if v_actor is null or not public.has_permission('settings.manage') then
    raise exception 'Hanya pengelola pengaturan yang dapat menyimpan pengaturan.'
      using errcode = '42501';
  end if;

  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Data pengaturan tidak valid.'
      using errcode = '22023';
  end if;

  -- Tolak kunci asing agar tabel tidak menjadi tempat sampah.
  for v_key in select jsonb_object_keys(p_settings)
  loop
    if not (v_key = any (v_allowed)) then
      raise exception 'Kunci pengaturan "%" tidak dikenal.', v_key
        using errcode = '22023';
    end if;
  end loop;

  for v_key in select jsonb_object_keys(p_settings)
  loop
    v_raw := p_settings -> v_key;

    if jsonb_typeof(v_raw) = 'null' then
      v_text := '';
    elsif jsonb_typeof(v_raw) = 'string' then
      v_text := btrim(v_raw #>> '{}');
    else
      raise exception 'Nilai pengaturan "%" harus berupa teks.', v_key
        using errcode = '22023';
    end if;

    if v_key = 'org_name' then
      if char_length(v_text) < 2 or char_length(v_text) > 60 then
        raise exception 'Nama organisasi harus 2 sampai 60 karakter.'
          using errcode = '22023';
      end if;
    elsif v_key = 'org_tagline' then
      if char_length(v_text) > 80 then
        raise exception 'Tagline maksimal 80 karakter.'
          using errcode = '22023';
      end if;
    elsif v_key = 'org_logo_url' then
      if char_length(v_text) > 300 then
        raise exception 'URL logo maksimal 300 karakter.'
          using errcode = '22023';
      end if;
      if v_text <> '' and v_text !~ '^(/|https?://)' then
        raise exception 'URL logo harus diawali "/" atau "http(s)://".'
          using errcode = '22023';
      end if;
    elsif v_key = 'contact_discord' then
      if char_length(v_text) > 120 then
        raise exception 'Kontak Discord maksimal 120 karakter.'
          using errcode = '22023';
      end if;
    end if;

    select s.value into v_prev
    from public.organization_settings s
    where s.key = v_key;

    if found then
      v_before := v_before || jsonb_build_object(v_key, v_prev);
    end if;

    insert into public.organization_settings (key, value, updated_by)
    values (v_key, to_jsonb(v_text), v_actor)
    on conflict (key) do update
      set value = excluded.value,
          updated_by = excluded.updated_by;

    v_after := v_after || jsonb_build_object(v_key, to_jsonb(v_text));
  end loop;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'settings.update',
    'organization_settings',
    null,
    v_before,
    v_after
  );

  return v_after;
end;
$$;

revoke all on function public.save_organization_settings(jsonb) from public, anon;
grant execute on function public.save_organization_settings(jsonb) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002400_settings.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002500_deposit_payment.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 9 (Pembayaran deposit)
-- 0025: status pembayaran pada setoran
--
-- Setoran barang menghasilkan nilai yang menjadi hak anggota.
-- Anggota kini menyatakan saat mengirim:
--   * hutang (bawaan) = nilainya belum dibayar, masuk antrean Payroll
--   * lunas           = uangnya sudah diterima tunai saat serah terima,
--                       sehingga tidak dihitung lagi di pendapatan
--                       belum dibayar dan tidak ikut dibayar Payroll
--
-- Kolomnya memakai enum yang sudah ada (public.order_payment_status)
-- agar istilah lunas/hutang konsisten dengan withdraw.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

alter table public.deposits
  add column if not exists payment_status public.order_payment_status
  not null default 'hutang';

create index if not exists deposits_unpaid_idx
  on public.deposits (user_id, payment_status)
  where status = 'diverifikasi' and payroll_id is null;

-- ------------------------------------------------------------
-- Pendapatan belum dibayar: abaikan setoran yang sudah lunas.
-- ------------------------------------------------------------
create or replace function public.unpaid_earnings(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(d.value), 0)::numeric(14, 2)
  from public.deposits d
  where d.user_id = p_user_id
    and d.status = 'diverifikasi'
    and d.payroll_id is null
    and d.payment_status = 'hutang';
$$;

revoke all on function public.unpaid_earnings(uuid) from public, anon;
grant execute on function public.unpaid_earnings(uuid) to authenticated;

-- ------------------------------------------------------------
-- Rekap pendapatan: lunas dihitung sebagai sudah dibayar.
-- ------------------------------------------------------------
drop view if exists public.earnings_overview;
create view public.earnings_overview
with (security_invoker = false) as
select
  p.id as user_id,
  p.ic_name,
  p.username,
  coalesce(sum(
    case
      when d.status = 'diverifikasi'
        and d.payroll_id is null
        and d.payment_status = 'hutang' then d.value
      else 0
    end
  ), 0)::numeric(14, 2) as unpaid_amount,
  count(*) filter (
    where d.status = 'diverifikasi'
      and d.payroll_id is null
      and d.payment_status = 'hutang'
  )::integer as unpaid_count,
  coalesce(sum(
    case
      when d.payroll_id is not null or d.payment_status = 'lunas' then d.value
      else 0
    end
  ), 0)::numeric(14, 2) as paid_amount,
  count(*) filter (where d.status = 'menunggu')::integer as pending_count
from public.profiles p
left join public.deposits d on d.user_id = p.id
where p.status = 'active'
  and (
    public.has_permission('payroll.pay')
    or p.id = (select auth.uid())
  )
group by p.id, p.ic_name, p.username;

revoke all on public.earnings_overview from public, anon;
grant select on public.earnings_overview to authenticated, service_role;

-- ------------------------------------------------------------
-- Kunci status: lunas tidak bisa dibatalkan lewat UPDATE langsung.
-- ------------------------------------------------------------
create or replace function public.protect_deposit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.item_id is distinct from old.item_id
     or new.quantity is distinct from old.quantity
     or new.unit_price is distinct from old.unit_price
     or new.value is distinct from old.value
     or new.period_start is distinct from old.period_start
     or new.period_end is distinct from old.period_end
     or new.created_at is distinct from old.created_at then
    raise exception 'Data setoran tidak boleh diubah setelah dikirim.'
      using errcode = '42501';
  end if;

  if old.status <> 'menunggu' and new.status is distinct from old.status then
    raise exception 'Setoran yang sudah diputuskan tidak dapat diubah statusnya.'
      using errcode = '42501';
  end if;

  if old.payroll_id is not null and new.payroll_id is distinct from old.payroll_id then
    raise exception 'Setoran yang sudah dibayar terkunci.'
      using errcode = '42501';
  end if;

  if old.payment_status = 'lunas'
     and new.payment_status is distinct from old.payment_status then
    raise exception 'Setoran yang sudah lunas tidak dapat diubah menjadi hutang.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists deposits_protect on public.deposits;
create trigger deposits_protect
before update on public.deposits
for each row execute function public.protect_deposit();

-- ------------------------------------------------------------
-- submit_deposit — versi satu barang, tambah p_payment_status
-- ------------------------------------------------------------
drop function if exists public.submit_deposit(uuid, integer, text);

create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null,
  p_payment_status text default 'hutang'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period := 'mingguan';
  v_bounds record;
  v_value numeric(14, 2);
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah deposit harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 9999 then
    raise exception 'Jumlah deposit melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id;

  if not found then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_item.is_sellable then
    raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if found then
    v_rule_id := v_rule.id;
    v_period := v_rule.period;
  else
    v_rule_id := null;
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_period, null);

  v_value := round(v_item.deposit_price * p_quantity, 2);

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note, payment_status
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note,
    v_payment
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_id,
    null,
    jsonb_build_object(
      'item', v_item.name,
      'quantity', p_quantity,
      'value', v_value,
      'period', v_period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu',
      'payment_status', v_payment::text
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text, text)
  from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- submit_deposits — tambah p_payment_status
-- ------------------------------------------------------------
drop function if exists public.submit_deposits(jsonb, text, text);

create or replace function public.submit_deposits(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'hutang'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_batch uuid := gen_random_uuid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
  v_row record;
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period;
  v_bounds record;
  v_value numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-deposit.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu deposit maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  -- Bukti harus berada di folder milik pengunggah.
  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada deposit tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua kiriman serentak diproses berurutan.
    select * into v_item
    from public.items
    where id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if v_item.is_sellable then
      raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_rule
    from public.deposit_rules
    where item_id = v_row.item_id
      and is_active;

    if found then
      v_rule_id := v_rule.id;
      v_period := v_rule.period;
    else
      v_rule_id := null;
      v_period := 'mingguan';
    end if;

    if v_item.deposit_price is null then
      raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_bounds
    from public.deposit_period_bounds(v_period, null);

    v_value := round(v_item.deposit_price * v_row.quantity, 2);

    insert into public.deposits (
      user_id, item_id, rule_id, quantity, unit_price, value,
      status, period_start, period_end, note, batch_id, proof_path,
      payment_status
    )
    values (
      v_actor, v_row.item_id, v_rule_id, v_row.quantity,
      v_item.deposit_price, v_value, 'menunggu',
      v_bounds.period_start, v_bounds.period_end,
      v_note, v_batch, v_proof, v_payment
    );

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_row.quantity,
      'value', v_value,
      'payment_status', v_payment::text
    );
  end loop;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_batch,
    null,
    jsonb_build_object(
      'batch_id', v_batch,
      'payment_status', v_payment,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_batch;
end;
$$;

revoke all on function public.submit_deposits(jsonb, text, text, text)
  from public, anon;
grant execute on function public.submit_deposits(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- pay_payroll — hanya membayar setoran berstatus hutang
-- ------------------------------------------------------------
create or replace function public.pay_payroll(
  p_user_id uuid,
  p_note text default null,
  p_deposit_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_total numeric(14, 2);
  v_count integer;
  v_payroll_id uuid;
  v_ids uuid[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.has_permission('payroll.pay') then
    raise exception 'Kamu tidak memiliki izin membayar pendapatan.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat membayar pendapatan sendiri.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = p_user_id and p.status = 'active'
  ) then
    raise exception 'Anggota tidak ditemukan atau belum aktif.'
      using errcode = 'P0002';
  end if;

  -- Kunci baris setoran yang akan dibayar, lalu hitung totalnya.
  select array_agg(d.id)
  into v_ids
  from (
    select d.id
    from public.deposits d
    where d.user_id = p_user_id
      and d.status = 'diverifikasi'
      and d.payroll_id is null
      and d.payment_status = 'hutang'
      and (p_deposit_ids is null or d.id = any (p_deposit_ids))
    for update
  ) d;

  if v_ids is null then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  select coalesce(sum(d.value), 0)::numeric(14, 2), count(*)::integer
  into v_total, v_count
  from public.deposits d
  where d.id = any (v_ids);

  if v_count = 0 then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  if v_total <= 0 then
    raise exception 'Total pendapatan nol; periksa harga setor barang.'
      using errcode = '22023';
  end if;

  insert into public.payrolls (user_id, total_amount, deposit_count, paid_by, note)
  values (p_user_id, v_total, v_count, v_actor, v_note)
  returning id into v_payroll_id;

  update public.deposits
  set payroll_id = v_payroll_id,
      payment_status = 'lunas'
  where id = any (v_ids);

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'payroll.pay',
    'payrolls',
    v_payroll_id,
    null,
    jsonb_build_object(
      'user_id', p_user_id,
      'total_amount', v_total,
      'deposit_count', v_count,
      'deposit_ids', v_ids,
      'note', v_note
    )
  );

  return v_payroll_id;
end;
$$;

revoke all on function public.pay_payroll(uuid, text, uuid[]) from public, anon;
grant execute on function public.pay_payroll(uuid, text, uuid[]) to authenticated;

-- ------------------------------------------------------------
-- settle_deposit_payment — tandai setoran lunas tanpa payroll
-- Dipakai bila uangnya dibayar tunai di luar antrean Payroll.
-- ------------------------------------------------------------
create or replace function public.settle_deposit_payment(p_deposit_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer := 0;
  v_owner uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.review') then
    raise exception 'Hanya peninjau setoran yang dapat menandai pembayaran.'
      using errcode = '42501';
  end if;

  if p_deposit_ids is null or array_length(p_deposit_ids, 1) is null then
    raise exception 'Tidak ada setoran yang dipilih.'
      using errcode = '22023';
  end if;

  select d.user_id into v_owner
  from public.deposits d
  where d.id = any (p_deposit_ids)
  limit 1;

  if v_owner is null then
    raise exception 'Setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_owner = v_actor then
    raise exception 'Tidak dapat menandai pembayaran setoran sendiri.'
      using errcode = '42501';
  end if;

  if exists (
    select 1 from public.deposits d
    where d.id = any (p_deposit_ids)
      and d.status <> 'diverifikasi'
  ) then
    raise exception 'Pembayaran hanya dapat ditandai lunas setelah setoran diverifikasi.'
      using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
  into v_before
  from public.deposits d
  where d.id = any (p_deposit_ids)
    and d.payment_status = 'hutang';

  update public.deposits
  set payment_status = 'lunas'
  where id = any (p_deposit_ids)
    and payment_status = 'hutang'
    and payroll_id is null;

  get diagnostics v_count = row_count;

  if v_count = 0 then
    return 0;
  end if;

  select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
  into v_after
  from public.deposits d
  where d.id = any (p_deposit_ids);

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.settle',
    'deposits',
    p_deposit_ids[1],
    v_before,
    v_after
  );

  return v_count;
end;
$$;

revoke all on function public.settle_deposit_payment(uuid[]) from public, anon;
grant execute on function public.settle_deposit_payment(uuid[]) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002500_deposit_payment.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002600_crafting.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 10 (Crafting)
-- 0026: Resep crafting, permintaan crafting, dan pemotongan stok
--
-- Alur:
--   * Waka/Oyabun menyusun resep: bahan + hasil per satu kali craft.
--   * Anggota mengirim permintaan crafting (menunggu persetujuan).
--     Bahan yang diminta langsung dicadangkan agar tidak dipakai
--     permintaan lain.
--   * Saat Waka menyetujui, bahan otomatis di-withdraw dari stok
--     brankas dan hasil crafting otomatis di-deposit ke brankas.
--     Keduanya tercatat sebagai pergerakan stok.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- Enum
-- ------------------------------------------------------------
do $$
begin
  create type public.crafting_status as enum (
    'menunggu', 'disetujui', 'ditolak', 'dibatalkan'
  );
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter type public.stock_movement_type add value if not exists 'crafting_withdraw';
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter type public.stock_movement_type add value if not exists 'crafting_deposit';
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Resep crafting
-- output_quantity = hasil per satu kali craft (satu batch).
-- ------------------------------------------------------------
create table if not exists public.crafting_recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (char_length(btrim(name)) between 2 and 100),
  description text,
  output_item_id uuid not null references public.items (id) on delete restrict,
  output_quantity integer not null default 1 check (output_quantity > 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists crafting_recipes_name_lower_unique
  on public.crafting_recipes (lower(btrim(name)));

create index if not exists crafting_recipes_active_idx
  on public.crafting_recipes (is_active, sort_order, name);

drop trigger if exists crafting_recipes_set_updated_at on public.crafting_recipes;
create trigger crafting_recipes_set_updated_at
before update on public.crafting_recipes
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Bahan resep (satu baris per barang)
-- ------------------------------------------------------------
create table if not exists public.crafting_recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.crafting_recipes (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (recipe_id, item_id)
);

create index if not exists crafting_recipe_ingredients_recipe_idx
  on public.crafting_recipe_ingredients (recipe_id);

create index if not exists crafting_recipe_ingredients_item_idx
  on public.crafting_recipe_ingredients (item_id);

-- ------------------------------------------------------------
-- Permintaan crafting
-- ------------------------------------------------------------
create table if not exists public.crafting_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  recipe_id uuid not null references public.crafting_recipes (id) on delete restrict,
  recipe_name text not null,
  output_item_id uuid not null references public.items (id) on delete restrict,
  output_item_name text not null,
  output_unit public.item_unit not null,
  output_quantity integer not null check (output_quantity > 0),
  batches integer not null check (batches > 0),
  status public.crafting_status not null default 'menunggu',
  note text,
  rejection_reason text,
  processed_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists crafting_requests_user_idx
  on public.crafting_requests (user_id, created_at desc);

create index if not exists crafting_requests_status_idx
  on public.crafting_requests (status, created_at desc);

create index if not exists crafting_requests_recipe_idx
  on public.crafting_requests (recipe_id);

drop trigger if exists crafting_requests_set_updated_at on public.crafting_requests;
create trigger crafting_requests_set_updated_at
before update on public.crafting_requests
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Bahan permintaan (snapshot saat dikirim)
-- ------------------------------------------------------------
create table if not exists public.crafting_request_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.crafting_requests (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  item_name text not null,
  unit public.item_unit not null,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now()
);

create index if not exists crafting_request_items_request_idx
  on public.crafting_request_items (request_id);

create index if not exists crafting_request_items_item_idx
  on public.crafting_request_items (item_id);

-- ------------------------------------------------------------
-- Reservasi bahan: jumlah pada permintaan yang masih menunggu
-- ------------------------------------------------------------
create or replace function public.crafting_reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(cri.quantity), 0)::integer
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cri.item_id = p_item_id
    and cr.status = 'menunggu';
$$;

revoke all on function public.crafting_reserved_stock_of(uuid) from public, anon;
grant execute on function public.crafting_reserved_stock_of(uuid) to authenticated;

-- ------------------------------------------------------------
-- View stok: physical - reserved order - reserved crafting
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end as pack_size,
  (coalesce(m.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as physical_pcs,
  ((coalesce(r.total, 0) + coalesce(c.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as reserved_pcs,
  ((coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- Guard stok: fisik tidak boleh negatif dan tidak boleh lebih
-- kecil dari stok yang dicadangkan (order + crafting).
-- ------------------------------------------------------------
create or replace function public.guard_stock_not_negative()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current integer;
  v_reserved integer;
  v_next integer;
begin
  perform 1
  from public.items
  where id = new.item_id
  for update;

  select coalesce(sum(m.quantity), 0)::integer
  into v_current
  from public.stock_movements m
  where m.item_id = new.item_id;

  v_next := v_current + new.quantity;

  if v_next < 0 then
    raise exception 'Stok tidak mencukupi: tersedia %, diminta %.',
      v_current, abs(new.quantity)
      using errcode = '23514';
  end if;

  v_reserved := public.reserved_stock_of(new.item_id)
    + public.crafting_reserved_stock_of(new.item_id);

  if v_next < v_reserved then
    raise exception 'Stok fisik (%) tidak boleh lebih kecil dari stok yang dicadangkan (%).',
      v_next, v_reserved
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- create_order — perbarui agar cadangan crafting ikut dihitung
-- Versi 0022 hanya mengurangi cadangan order. Tanpa perubahan ini,
-- withdraw baru bisa mengambil stok yang sedang dicadangkan untuk
-- permintaan crafting.
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'lunas'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'lunas');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_subtotal := round(v_price * v_row.quantity, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path, payment_status
  )
  values (
    v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof, v_payment
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'payment_status', v_payment,
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text)
  from public, anon;
grant execute on function public.create_order(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.crafting_recipes enable row level security;
alter table public.crafting_recipe_ingredients enable row level security;
alter table public.crafting_requests enable row level security;
alter table public.crafting_request_items enable row level security;

revoke all on public.crafting_recipes from anon;
revoke all on public.crafting_recipe_ingredients from anon;
revoke all on public.crafting_requests from anon;
revoke all on public.crafting_request_items from anon;

grant select on public.crafting_recipes to authenticated;
grant select on public.crafting_recipe_ingredients to authenticated;
grant select on public.crafting_requests to authenticated;
grant select on public.crafting_request_items to authenticated;

grant all privileges on public.crafting_recipes to service_role;
grant all privileges on public.crafting_recipe_ingredients to service_role;
grant all privileges on public.crafting_requests to service_role;
grant all privileges on public.crafting_request_items to service_role;

drop policy if exists "crafting_recipes_select_active" on public.crafting_recipes;
create policy "crafting_recipes_select_active"
on public.crafting_recipes for select
to authenticated
using (public.is_active_member());

drop policy if exists "crafting_recipe_ingredients_select_active"
  on public.crafting_recipe_ingredients;
create policy "crafting_recipe_ingredients_select_active"
on public.crafting_recipe_ingredients for select
to authenticated
using (public.is_active_member());

drop policy if exists "crafting_requests_select_own" on public.crafting_requests;
create policy "crafting_requests_select_own"
on public.crafting_requests for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "crafting_requests_select_review" on public.crafting_requests;
create policy "crafting_requests_select_review"
on public.crafting_requests for select
to authenticated
using (public.has_permission('orders.review'));

drop policy if exists "crafting_request_items_select" on public.crafting_request_items;
create policy "crafting_request_items_select"
on public.crafting_request_items for select
to authenticated
using (
  exists (
    select 1
    from public.crafting_requests cr
    where cr.id = crafting_request_items.request_id
      and (
        cr.user_id = (select auth.uid())
        or public.has_permission('orders.review')
      )
  )
);

-- Tanpa policy INSERT/UPDATE/DELETE: semua penulisan lewat RPC.

-- ------------------------------------------------------------
-- save_crafting_recipe — buat atau ubah resep (Waka/Oyabun)
-- p_ingredients: [{ "item_id": uuid, "quantity": int }, ...]
-- ------------------------------------------------------------
create or replace function public.save_crafting_recipe(
  p_id uuid,
  p_name text,
  p_description text,
  p_output_item_id uuid,
  p_output_quantity integer,
  p_ingredients jsonb,
  p_is_active boolean default true,
  p_sort_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_output_name text;
  v_before jsonb;
  v_after jsonb;
  v_recipe_id uuid;
  v_row record;
  v_lines jsonb := '[]'::jsonb;
  v_count integer;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah resep crafting.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Nama resep harus 2 sampai 100 karakter.'
      using errcode = '22023';
  end if;

  if p_output_item_id is null then
    raise exception 'Barang hasil crafting wajib dipilih.'
      using errcode = '22023';
  end if;

  select i.name into v_output_name
  from public.items i
  where i.id = p_output_item_id;

  if v_output_name is null then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_output_quantity is null or p_output_quantity <= 0
     or p_output_quantity > 999999 then
    raise exception 'Hasil per craft harus antara 1 dan 999999.'
      using errcode = '22023';
  end if;

  if p_ingredients is null
     or jsonb_typeof(p_ingredients) <> 'array'
     or jsonb_array_length(p_ingredients) = 0 then
    raise exception 'Resep harus memiliki minimal satu bahan.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_ingredients) > 30 then
    raise exception 'Satu resep maksimal memuat 30 jenis bahan.'
      using errcode = '22023';
  end if;

  -- Bahan harus unik dan bukan barang hasil itu sendiri.
  if exists (
    select 1
    from jsonb_array_elements(p_ingredients) as entry
    group by (entry ->> 'item_id')
    having count(*) > 1
  ) then
    raise exception 'Bahan yang sama tidak boleh dipilih dua kali.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      (entry ->> 'quantity')::integer as quantity
    from jsonb_array_elements(p_ingredients) as entry
  loop
    if v_row.item_id is null then
      raise exception 'Bahan resep tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0
       or v_row.quantity > 999999 then
      raise exception 'Jumlah bahan harus antara 1 dan 999999.'
        using errcode = '22023';
    end if;

    if v_row.item_id = p_output_item_id then
      raise exception 'Barang hasil tidak boleh menjadi bahan resepnya sendiri.'
        using errcode = '22023';
    end if;

    select count(*) into v_count
    from public.items i
    where i.id = v_row.item_id;

    if v_count = 0 then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'quantity', v_row.quantity
    );
  end loop;

  if p_id is null then
    insert into public.crafting_recipes (
      name, description, output_item_id, output_quantity,
      is_active, sort_order, created_by, updated_by
    )
    values (
      v_name, v_description, p_output_item_id, p_output_quantity,
      coalesce(p_is_active, true), coalesce(p_sort_order, 0),
      v_actor, v_actor
    )
    returning id into v_recipe_id;

    insert into public.crafting_recipe_ingredients (recipe_id, item_id, quantity)
    select
      v_recipe_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = v_recipe_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.create', 'crafting_recipes', v_recipe_id,
      null,
      v_after || jsonb_build_object('ingredients', v_lines)
    );
  else
    select to_jsonb(r) into v_before
    from public.crafting_recipes r
    where r.id = p_id
    for update;

    if v_before is null then
      raise exception 'Resep crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.crafting_recipes
    set name = v_name,
        description = v_description,
        output_item_id = p_output_item_id,
        output_quantity = p_output_quantity,
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        updated_by = v_actor
    where id = p_id;

    delete from public.crafting_recipe_ingredients
    where recipe_id = p_id;

    insert into public.crafting_recipe_ingredients (recipe_id, item_id, quantity)
    select
      p_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.update', 'crafting_recipes', p_id,
      v_before,
      v_after || jsonb_build_object('ingredients', v_lines)
    );

    v_recipe_id := p_id;
  end if;

  return v_recipe_id;
exception
  when unique_violation then
    raise exception 'Nama resep sudah digunakan.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) from public, anon;
grant execute on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) to authenticated;

-- ------------------------------------------------------------
-- submit_crafting — anggota mengirim permintaan crafting
-- Bahan langsung dicadangkan lewat status 'menunggu'.
-- ------------------------------------------------------------
create or replace function public.submit_crafting(
  p_recipe_id uuid,
  p_batches integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_recipe public.crafting_recipes;
  v_output public.items;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_required integer;
  v_output_quantity integer;
  v_request_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim permintaan crafting.'
      using errcode = '42501';
  end if;

  if p_batches is null or p_batches <= 0 or p_batches > 999 then
    raise exception 'Jumlah craft harus antara 1 dan 999.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  select * into v_recipe
  from public.crafting_recipes
  where id = p_recipe_id
  for update;

  if not found then
    raise exception 'Resep crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if not v_recipe.is_active then
    raise exception 'Resep "%" sedang tidak aktif.', v_recipe.name
      using errcode = '22023';
  end if;

  v_output_quantity := v_recipe.output_quantity * p_batches;

  if v_output_quantity > 999999 then
    raise exception 'Hasil crafting melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_output
  from public.items
  where id = v_recipe.output_item_id;

  if not found then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  for v_row in
    select cri.item_id, cri.quantity
    from public.crafting_recipe_ingredients cri
    where cri.recipe_id = p_recipe_id
    order by cri.item_id
  loop
    -- Kunci baris bahan agar dua permintaan serentak diproses berurutan.
    select i.id, i.name into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_required := v_row.quantity * p_batches;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_required then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
        v_item.name, greatest(v_available, 0), v_required
        using errcode = '23514';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_required
    );
  end loop;

  insert into public.crafting_requests (
    user_id, recipe_id, recipe_name,
    output_item_id, output_item_name, output_unit, output_quantity,
    batches, status, note
  )
  values (
    v_actor, v_recipe.id, v_recipe.name,
    v_recipe.output_item_id, v_output.name, v_output.unit, v_output_quantity,
    p_batches, 'menunggu', v_note
  )
  returning id into v_request_id;

  insert into public.crafting_request_items (
    request_id, item_id, item_name, unit, quantity
  )
  select
    v_request_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    i.unit,
    (line ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) as line
  join public.items i on i.id = (line ->> 'item_id')::uuid;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'crafting.submit',
    'crafting_requests',
    v_request_id,
    null,
    jsonb_build_object(
      'recipe_id', v_recipe.id,
      'recipe_name', v_recipe.name,
      'batches', p_batches,
      'output_item', v_output.name,
      'output_quantity', v_output_quantity,
      'status', 'menunggu',
      'ingredients', v_lines,
      'note', v_note
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_crafting(uuid, integer, text) from public, anon;
grant execute on function public.submit_crafting(uuid, integer, text) to authenticated;

-- ------------------------------------------------------------
-- decide_crafting — ACC / tolak permintaan crafting
-- ACC: bahan dipotong (withdraw) dan hasil ditambahkan (deposit).
-- ------------------------------------------------------------
create or replace function public.decide_crafting(
  p_request_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.crafting_requests;
  v_item record;
  v_output public.items;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau yang dapat memproses permintaan crafting.'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.crafting_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Permintaan crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_request.status <> 'menunggu' then
    raise exception 'Permintaan crafting ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_request.user_id = v_actor then
    raise exception 'Tidak dapat memproses permintaan crafting sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_request);

  if p_approve then
    -- Status berubah lebih dulu agar reservasi permintaan ini lepas
    -- sebelum stok fisik dipotong.
    update public.crafting_requests
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_request_id;

    for v_item in
      select cri.item_id, cri.item_name, cri.quantity
      from public.crafting_request_items cri
      where cri.request_id = p_request_id
      order by cri.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_item.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_item.item_id;

      v_reserved := public.reserved_stock_of(v_item.item_id)
        + public.crafting_reserved_stock_of(v_item.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_item.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.item_name, greatest(v_available, 0), v_item.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_item.item_id,
        'crafting_withdraw',
        -v_item.quantity,
        p_request_id,
        v_actor,
        'Bahan crafting: ' || v_request.recipe_name
      );
    end loop;

    select * into v_output
    from public.items
    where id = v_request.output_item_id
    for update;

    if not found then
      raise exception 'Barang hasil crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    insert into public.stock_movements (
      item_id, movement_type, quantity, reference_id, actor_id, note
    )
    values (
      v_request.output_item_id,
      'crafting_deposit',
      v_request.output_quantity,
      p_request_id,
      v_actor,
      'Hasil crafting: ' || v_request.recipe_name
    );
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.crafting_requests
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_request_id;
  end if;

  select to_jsonb(cr) into v_after
  from public.crafting_requests cr
  where cr.id = p_request_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'crafting.approve' else 'crafting.reject' end,
    'crafting_requests',
    p_request_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_crafting(uuid, boolean, text) from public, anon;
grant execute on function public.decide_crafting(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------
-- cancel_crafting — anggota membatalkan permintaan miliknya
-- ------------------------------------------------------------
create or replace function public.cancel_crafting(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.crafting_requests;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.crafting_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Permintaan crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_request.user_id <> v_actor then
    raise exception 'Hanya pemilik permintaan yang dapat membatalkannya.'
      using errcode = '42501';
  end if;

  if v_request.status <> 'menunggu' then
    raise exception 'Hanya permintaan yang masih menunggu dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_request);

  update public.crafting_requests
  set status = 'dibatalkan',
      decided_at = now()
  where id = p_request_id;

  select to_jsonb(cr) into v_after
  from public.crafting_requests cr
  where cr.id = p_request_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor, 'crafting.cancel', 'crafting_requests', p_request_id,
    v_before, v_after
  );
end;
$$;

revoke all on function public.cancel_crafting(uuid) from public, anon;
grant execute on function public.cancel_crafting(uuid) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002600_crafting.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002700_paketan_units.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 10 (Crafting)
-- 0027: satuan barang "Paketan" Haram dihitung per Pcs
--
-- Barang Paketan Jamur, Paketan Singkong, dan Paketan Borax
-- sebelumnya didaftarkan dengan satuan 'paket' tetapi tanpa isi
-- paket (pack_contents kosong). Akibatnya resep crafting
-- menampilkan "Paket" padahal stoknya dihitung per buah.
--
-- Migrasi ini hanya mengubah label satuan menjadi 'pcs' dan
-- TIDAK mengubah angka stok: pack_size barang tersebut memang 1,
-- sehingga 1 paket = 1 pcs.
--
-- Barang yang sudah punya isi paket (mis. "100 Pcs") tidak
-- disentuh agar konversi pcs-nya tetap benar.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

update public.items
set unit = 'pcs'
where lower(btrim(name)) in (
    'paketan jamur',
    'paketan singkong',
    'paketan borax'
  )
  and pack_contents is null
  and unit <> 'pcs';

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002700_paketan_units.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002800_tambang_bundle.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Fase 10 (Crafting)
-- 0028: Paketan Tambang dipecah menjadi Emas, Besi, Tembaga
--
-- Paketan Tambang kini hanya ada saat setoran. Saat Waka
-- memverifikasi setoran paket, stok yang masuk ke brankas adalah
-- komponennya:
--   1 Paketan Tambang = 21 Emas + 42 Besi + 56 Tembaga
-- Paket itu sendiri tidak pernah punya stok; ia hanya "bungkus"
-- setoran. Komponen dipakai sebagai bahan crafting.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Barang komponen (Emas, Besi, Tembaga)
-- ------------------------------------------------------------
with data (name, subcategory, unit, image_path, sort_order) as (
  values
    ('Emas', 'Tambang', 'pcs', '/images/item-inventory/emas.webp', 24),
    ('Besi', 'Tambang', 'pcs', '/images/item-inventory/besi.webp', 25),
    ('Tembaga', 'Tambang', 'pcs', '/images/item-inventory/tembaga.webp', 26)
)
insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, sell_price_kotor, deposit_price, currency, min_stock,
  image_path, requires_deposit, is_sellable, is_active, sort_order
)
select
  c.id,
  d.name,
  d.subcategory,
  d.unit::public.item_unit,
  null,
  null,
  null,
  100,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  false,
  false,
  true,
  d.sort_order
from data d
join public.categories c on lower(btrim(c.name)) = 'disnaker'
where not exists (
  select 1 from public.items i where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- 2. Isi paket
-- ------------------------------------------------------------
create table if not exists public.item_bundle_contents (
  id uuid primary key default gen_random_uuid(),
  bundle_item_id uuid not null references public.items (id) on delete cascade,
  component_item_id uuid not null references public.items (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (bundle_item_id, component_item_id),
  check (bundle_item_id <> component_item_id)
);

create index if not exists item_bundle_contents_bundle_idx
  on public.item_bundle_contents (bundle_item_id);

create index if not exists item_bundle_contents_component_idx
  on public.item_bundle_contents (component_item_id);

alter table public.item_bundle_contents enable row level security;

revoke all on public.item_bundle_contents from anon;
grant select on public.item_bundle_contents to authenticated;
grant all privileges on public.item_bundle_contents to service_role;

drop policy if exists "item_bundle_contents_select_active"
  on public.item_bundle_contents;
create policy "item_bundle_contents_select_active"
on public.item_bundle_contents for select
to authenticated
using (public.is_active_member());

-- Isi Paketan Tambang. Baris lama diganti agar idempoten.
delete from public.item_bundle_contents bc
using public.items b
where bc.bundle_item_id = b.id
  and lower(btrim(b.name)) = 'paketan tambang';

insert into public.item_bundle_contents (
  bundle_item_id, component_item_id, quantity
)
select b.id, c.id, q.quantity
from public.items b
join (
  values ('Emas', 21), ('Besi', 42), ('Tembaga', 56)
) as q (component_name, quantity) on true
join public.items c on lower(btrim(c.name)) = lower(btrim(q.component_name))
where lower(btrim(b.name)) = 'paketan tambang'
on conflict (bundle_item_id, component_item_id) do update
set quantity = excluded.quantity;

-- Paket hanya untuk setoran, bukan barang jual.
update public.items
set is_sellable = false,
    sell_price = null,
    sell_price_kotor = null,
    deposit_price = 12000
where lower(btrim(name)) = 'paketan tambang';

-- ------------------------------------------------------------
-- 2b. Resep lama yang memakai Paketan Tambang dipecah ke komponen
-- agar resep tidak menunjuk barang yang tidak punya stok.
-- ------------------------------------------------------------
insert into public.crafting_recipe_ingredients (recipe_id, item_id, quantity)
select
  cri.recipe_id,
  bc.component_item_id,
  cri.quantity * bc.quantity
from public.crafting_recipe_ingredients cri
join public.item_bundle_contents bc on bc.bundle_item_id = cri.item_id
where cri.item_id = (
  select id from public.items where lower(btrim(name)) = 'paketan tambang'
)
on conflict (recipe_id, item_id) do update
set quantity = public.crafting_recipe_ingredients.quantity + excluded.quantity;

delete from public.crafting_recipe_ingredients cri
using public.items b
where cri.item_id = b.id
  and lower(btrim(b.name)) = 'paketan tambang';

-- ------------------------------------------------------------
-- 3. View stok: tandai barang paket setoran
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end as pack_size,
  (coalesce(m.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as physical_pcs,
  ((coalesce(r.total, 0) + coalesce(c.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as reserved_pcs,
  ((coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- 4. verify_deposit — pecah paket menjadi komponen
-- Bila barang setoran punya isi paket, stok yang masuk adalah
-- komponennya; paketnya sendiri tidak menambah stok.
-- ------------------------------------------------------------
create or replace function public.verify_deposit(
  p_deposit_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deposit public.deposits;
  v_item_name text;
  v_has_bundle boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.review') then
    raise exception 'Kamu tidak memiliki izin memverifikasi setoran.'
      using errcode = '42501';
  end if;

  select * into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'Setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deposit.status <> 'menunggu' then
    raise exception 'Setoran ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deposit.user_id = v_actor then
    raise exception 'Tidak dapat memverifikasi setoran sendiri.'
      using errcode = '42501';
  end if;

  select i.name into v_item_name from public.items i where i.id = v_deposit.item_id;

  v_before := to_jsonb(v_deposit);

  if p_approve then
    update public.deposits
    set status = 'diverifikasi',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = null
    where id = p_deposit_id;

    select exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id
    ) into v_has_bundle;

    if v_has_bundle then
      -- Paket setoran: stok masuk sebagai komponen.
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      select
        bc.component_item_id,
        'setoran',
        bc.quantity * v_deposit.quantity,
        p_deposit_id,
        v_actor,
        'Setoran ' || coalesce(v_item_name, 'paket')
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id;
    else
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_deposit.item_id,
        'setoran',
        v_deposit.quantity,
        p_deposit_id,
        v_actor,
        'Setoran diverifikasi'
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.deposits
    set status = 'ditolak',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deposit_id;
  end if;

  select to_jsonb(d) into v_after
  from public.deposits d
  where d.id = p_deposit_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'deposit.verify' else 'deposit.reject' end,
    'deposits',
    p_deposit_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.verify_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.verify_deposit(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002800_tambang_bundle.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210002900_item_images_v2.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Ikon Barang (revisi)
-- 0029: mengganti image_path beberapa barang dengan ikon baru
-- beresolusi lebih tinggi (128x128, latar transparan).
--
-- Berbeda dengan 0017 yang hanya mengisi image_path kosong,
-- migrasi ini menimpa path lama karena memang mengganti ikon.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    -- Prepare (Amunisi)
    ('Peluru .50 BMG', 'ammo-50bmg.webp'),
    ('Peluru 7.62x39', 'ammo-762x39.webp'),
    ('Peluru .44 Magnum', 'ammo-da.webp'),

    -- Alat Rampok/Heist
    ('Alat Peretas', 'microchip.webp'),

    -- Disnaker
    ('Kulit Babi', 'kulit-babi.webp'),

    -- Barang Haram
    ('Bibit jamur', 'bibit-jamur.webp'),
    ('Bibit Singkong', 'bibit-singkong.webp'),
    ('Bibit Borax', 'bibit-borax.webp'),
    ('Singkong Mentah', 'singkong-mentah.webp'),
    ('Paketan Jamur', 'paketan-jamur.webp'),
    ('Paketan Singkong', 'paketan-singkong.webp'),
    ('Paketan Borax', 'paketan-borax.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name));

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210002900_item_images_v2.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003000_stock_thresholds.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Ambang Stok Minimum Awal
-- 0030: mengisi min_stock untuk barang yang masih 0.
--
-- Sebelum migrasi ini semua barang punya min_stock = 0, sehingga
-- status "menipis" tidak pernah muncul dan peringatan stok di
-- dashboard hanya menampilkan barang yang benar-benar habis.
--
-- Nilai di bawah adalah titik awal yang wajar, bukan aturan bisnis
-- baku. Waka dapat mengubahnya per barang lewat Kelola Barang.
-- Hanya barang dengan min_stock = 0 yang diisi, sehingga angka yang
-- sudah diatur manual tidak tertimpa saat migrasi dijalankan ulang.
-- Paket setoran (bundle) dilewati karena tidak punya stok sendiri.
-- ============================================================

with defaults (category_name, unit, threshold) as (
  values
    -- Barang curah Disnaker: 3 paket atau 10 pcs.
    ('Disnaker', 'paket', 3),
    ('Disnaker', 'pcs', 10),
    -- Bahan olahan haram dipakai crafting, cadangannya lebih tinggi.
    ('Barang Haram', 'pcs', 10),
    -- Senjata, armor, amunisi, attachment, dan alat heist bersifat
    -- satuan; 2 buah sudah cukup sebagai peringatan.
    ('Prepare', 'pcs', 2),
    ('Attachment', 'pcs', 2),
    ('Alat Rampok/Heist', 'pcs', 2)
)
update public.items i
set min_stock = d.threshold
from defaults d
join public.categories c
  on lower(btrim(c.name)) = lower(btrim(d.category_name))
where i.category_id = c.id
  and i.unit::text = d.unit
  and i.min_stock = 0
  and not exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  );

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003000_stock_thresholds.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003100_threshold_fallback.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Ambang Stok untuk Satuan Lain
-- 0031: melengkapi min_stock untuk barang yang satuannya belum
-- tercakup aturan migrasi 0030.
--
-- Migrasi 0030 mengisi ambang berdasarkan pasangan kategori+satuan
-- (paket/pcs). Barang yang satuannya diubah manual menjadi 'clip'
-- — mis. Peluru .44 Magnum — tidak ikut terisi sehingga tetap 0
-- dan status "menipis" tidak pernah muncul untuk barang itu.
--
-- Migrasi ini memakai ambang per kategori tanpa melihat satuan,
-- tetapi hanya menyentuh barang yang min_stock-nya masih 0.
-- Angka yang sudah diatur manual tidak tertimpa.
-- Paket setoran (bundle) tetap dilewati karena tidak punya stok
-- sendiri. Idempoten: aman dijalankan berulang.
-- ============================================================

with defaults (category_name, threshold) as (
  values
    ('Disnaker', 3),
    ('Barang Haram', 10),
    ('Prepare', 2),
    ('Attachment', 2),
    ('Alat Rampok/Heist', 2)
)
update public.items i
set min_stock = d.threshold
from defaults d
join public.categories c
  on lower(btrim(c.name)) = lower(btrim(d.category_name))
where i.category_id = c.id
  and i.min_stock = 0
  and not exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  );

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003100_threshold_fallback.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003200_stock_in_pcs.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Stok dalam Pcs
-- 0032: seluruh jumlah stok disimpan dan ditampilkan dalam Pcs.
--
-- Aturan baru:
--   * Jumlah barang (stok, order, setoran, crafting) selalu Pcs.
--   * `items.unit` hanya menentukan satuan HARGA:
--       - 'paket' → harga berlaku per paket (mis. Rp15.000 / 100 pcs)
--       - 'pcs'   → harga per pcs
--       - 'clip'  → harga per clip (mis. Rp70.000 / 50 pcs)
--   * `pack_size` = jumlah pcs per satuan harga (dari `pack_contents`).
--   * Nilai uang dihitung proporsional:
--       nilai = harga_per_satuan × jumlah_pcs / pack_size
--     sehingga 250 pcs dari paket isi 100 = 2,5 × harga paket.
--
-- Konversi data lama hanya dilakukan sekali (ditandai di
-- organization_settings) agar aman dijalankan berulang.
-- Bahan resep crafting TIDAK dikonversi: angkanya memang sudah
-- ditulis dalam pcs (mis. 420 Kaca), bukan paket.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Helper: jumlah pcs per satuan harga
-- ------------------------------------------------------------
create or replace function public.item_pack_size(p_pack_contents text)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then greatest((substring(p_pack_contents from '[0-9]+'))::integer, 1)
    else 1
  end;
$$;

revoke all on function public.item_pack_size(text) from public, anon;
grant execute on function public.item_pack_size(text) to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Konversi data lama dari satuan (paket/clip) ke pcs
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1
    from public.organization_settings
    where key = 'stock_unit_pcs_v1'
      and value = 'true'::jsonb
  ) then
    raise notice 'Konversi stok ke pcs sudah pernah dijalankan; dilewati.';
    return;
  end if;

  -- Riwayat stok dan setoran dilindungi trigger insert-only.
  -- Dibuka sementara hanya untuk konversi ini, lalu ditutup lagi.
  alter table public.stock_movements
    disable trigger stock_movements_block_update;
  alter table public.deposits
    disable trigger deposits_protect;

  update public.stock_movements m
  set quantity = m.quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = m.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Order: jumlah menjadi pcs; harga & subtotal snapshot tetap,
  -- karena subtotal lama = harga_paket × jumlah_paket.
  update public.order_items oi
  set quantity = oi.quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = oi.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Setoran: jumlah menjadi pcs; unit_price tetap per paket dan
  -- value tetap, sehingga nilai pendapatan tidak berubah.
  update public.deposits d
  set quantity = d.quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = d.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Target setoran wajib ikut menjadi pcs.
  update public.deposit_rules dr
  set target_quantity =
    dr.target_quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = dr.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Ambang stok minimum ikut menjadi pcs.
  update public.items i
  set min_stock = i.min_stock * public.item_pack_size(i.pack_contents)
  where public.item_pack_size(i.pack_contents) > 1;

  alter table public.stock_movements
    enable trigger stock_movements_block_update;
  alter table public.deposits
    enable trigger deposits_protect;

  insert into public.organization_settings (key, value)
  values ('stock_unit_pcs_v1', 'true'::jsonb)
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now();
end $$;

-- ------------------------------------------------------------
-- 3. View stok: semua jumlah dalam pcs
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  public.item_pack_size(i.pack_contents) as pack_size,
  -- Kolom *_pcs dipertahankan untuk kompatibilitas; kini sama
  -- dengan stok karena satuannya memang sudah pcs.
  coalesce(m.total, 0)::integer as physical_pcs,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_pcs,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)::numeric
        / public.item_pack_size(i.pack_contents)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003200_stock_in_pcs.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003300_stock_in_pcs_rpc.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — RPC Mengikuti Stok Pcs
-- 0033: menyesuaikan perhitungan uang pada RPC agar jumlah
-- barang dibaca sebagai pcs, sementara harga tetap per satuan
-- (paket/pcs/clip).
--
-- Nilai  = harga_per_satuan × jumlah_pcs / pack_size
-- Batas jumlah dinaikkan karena pcs jauh lebih besar dari paket
-- (mis. 100 paket = 10.000 pcs).
-- ============================================================

-- ------------------------------------------------------------
-- 1. create_order — subtotal proporsional
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'lunas'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_pack_size integer;
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'lunas');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.pack_contents,
      i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_pack_size := public.item_pack_size(v_item.pack_contents);
    v_subtotal := round(v_price * v_row.quantity / v_pack_size, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'pack_size', v_pack_size,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path, payment_status
  )
  values (
    v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof, v_payment
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'payment_status', v_payment,
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text)
  from public, anon;
grant execute on function public.create_order(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 2. submit_deposit — nilai proporsional
-- ------------------------------------------------------------
drop function if exists public.submit_deposit(uuid, integer, text);

create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null,
  p_payment_status text default 'hutang'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period := 'mingguan';
  v_bounds record;
  v_value numeric(14, 2);
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah deposit harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 999999 then
    raise exception 'Jumlah deposit melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id;

  if not found then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_item.is_sellable then
    raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if found then
    v_rule_id := v_rule.id;
    v_period := v_rule.period;
  else
    v_rule_id := null;
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_period, null);

  v_value := round(
    v_item.deposit_price * p_quantity
      / public.item_pack_size(v_item.pack_contents),
    2
  );

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note, payment_status
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note,
    v_payment
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_id,
    null,
    jsonb_build_object(
      'item', v_item.name,
      'quantity', p_quantity,
      'pack_size', public.item_pack_size(v_item.pack_contents),
      'value', v_value,
      'period', v_period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu',
      'payment_status', v_payment::text
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text, text)
  from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 3. submit_deposits — nilai proporsional per baris
-- ------------------------------------------------------------
drop function if exists public.submit_deposits(jsonb, text, text);

create or replace function public.submit_deposits(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'hutang'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_batch uuid := gen_random_uuid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
  v_row record;
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period;
  v_bounds record;
  v_value numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-deposit.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu deposit maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  -- Bukti harus berada di folder milik pengunggah.
  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada deposit tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua kiriman serentak diproses berurutan.
    select * into v_item
    from public.items
    where id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if v_item.is_sellable then
      raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_rule
    from public.deposit_rules
    where item_id = v_row.item_id
      and is_active;

    if found then
      v_rule_id := v_rule.id;
      v_period := v_rule.period;
    else
      v_rule_id := null;
      v_period := 'mingguan';
    end if;

    if v_item.deposit_price is null then
      raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_bounds
    from public.deposit_period_bounds(v_period, null);

    v_value := round(
      v_item.deposit_price * v_row.quantity
        / public.item_pack_size(v_item.pack_contents),
      2
    );

    insert into public.deposits (
      user_id, item_id, rule_id, quantity, unit_price, value,
      status, period_start, period_end, note, batch_id, proof_path,
      payment_status
    )
    values (
      v_actor, v_row.item_id, v_rule_id, v_row.quantity,
      v_item.deposit_price, v_value, 'menunggu',
      v_bounds.period_start, v_bounds.period_end,
      v_note, v_batch, v_proof, v_payment
    );

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_row.quantity,
      'pack_size', public.item_pack_size(v_item.pack_contents),
      'value', v_value,
      'payment_status', v_payment::text
    );
  end loop;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_batch,
    null,
    jsonb_build_object(
      'batch_id', v_batch,
      'payment_status', v_payment,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_batch;
end;
$$;

revoke all on function public.submit_deposits(jsonb, text, text, text)
  from public, anon;
grant execute on function public.submit_deposits(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 4. verify_deposit — paket setoran dipecah sesuai pcs
-- ------------------------------------------------------------
create or replace function public.verify_deposit(
  p_deposit_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deposit public.deposits;
  v_item_name text;
  v_pack_size integer;
  v_has_bundle boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.review') then
    raise exception 'Kamu tidak memiliki izin memverifikasi setoran.'
      using errcode = '42501';
  end if;

  select * into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'Setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deposit.status <> 'menunggu' then
    raise exception 'Setoran ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deposit.user_id = v_actor then
    raise exception 'Tidak dapat memverifikasi setoran sendiri.'
      using errcode = '42501';
  end if;

  select i.name, public.item_pack_size(i.pack_contents)
  into v_item_name, v_pack_size
  from public.items i
  where i.id = v_deposit.item_id;

  v_before := to_jsonb(v_deposit);

  if p_approve then
    update public.deposits
    set status = 'diverifikasi',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = null
    where id = p_deposit_id;

    select exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id
    ) into v_has_bundle;

    if v_has_bundle then
      -- Paket setoran: stok masuk sebagai komponen.
      -- Jumlah setoran dalam pcs diubah dulu menjadi jumlah paket.
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      select
        bc.component_item_id,
        'setoran',
        round(
          bc.quantity * v_deposit.quantity
            / greatest(v_pack_size, 1)::numeric
        )::integer,
        p_deposit_id,
        v_actor,
        'Setoran ' || coalesce(v_item_name, 'paket')
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id;
    else
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_deposit.item_id,
        'setoran',
        v_deposit.quantity,
        p_deposit_id,
        v_actor,
        'Setoran diverifikasi'
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.deposits
    set status = 'ditolak',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deposit_id;
  end if;

  select to_jsonb(d) into v_after
  from public.deposits d
  where d.id = p_deposit_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'deposit.verify' else 'deposit.reject' end,
    'deposits',
    p_deposit_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.verify_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.verify_deposit(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003300_stock_in_pcs_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003400_withdraw_bundles.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Paket Withdraw
-- 0034: paket siap-ambil (PAKET PYTHON, PAKET SMG MK2, FULL SET).
--
-- Sebelumnya `item_bundle_contents` hanya dipakai untuk paket
-- setoran (Paketan Tambang): stok paket masuk sebagai komponen
-- saat setoran diverifikasi. Kini ada jenis kedua:
--
--   deposit  → paket setoran. Tidak punya stok sendiri; saat
--              setoran diverifikasi, stok masuk sebagai komponen.
--   withdraw → paket ambil. Tidak punya stok sendiri; saat order
--              disetujui, stok keluar dari komponennya.
--
-- Stok tersedia paket withdraw dihitung dari komponen:
--   min( floor(stok_komponen / kebutuhan_per_paket) )
-- Harga paket = jumlah harga komponennya (disimpan eksplisit
-- sehingga bisa diubah Waka lewat Kelola Barang).
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Jenis paket
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'bundle_kind') then
    create type public.bundle_kind as enum ('deposit', 'withdraw');
  end if;
end $$;

alter table public.items
  add column if not exists bundle_kind public.bundle_kind;

comment on column public.items.bundle_kind is
  'Jenis paket: deposit (stok masuk komponen saat verifikasi) atau withdraw (stok keluar komponen saat ACC).';

update public.items
set bundle_kind = 'deposit'
where lower(btrim(name)) = 'paketan tambang'
  and bundle_kind is null;

-- ------------------------------------------------------------
-- 2. Barang paket withdraw
-- ------------------------------------------------------------
with data (name, subcategory, sort_order, image_path) as (
  values
    ('PAKET PYTHON', 'Paket', 90, '/images/item-inventory/weapon_revolver_mk2.webp'),
    ('PAKET SMG MK2', 'Paket', 91, '/images/item-inventory/weapon_smg_mk2.webp'),
    ('FULL SET', 'Paket', 92, null)
)
insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, sell_price_kotor, deposit_price, currency, min_stock,
  image_path, requires_deposit, is_sellable, is_active, sort_order,
  bundle_kind
)
select
  c.id,
  d.name,
  d.subcategory,
  'paket'::public.item_unit,
  '1 Paket',
  null,
  null,
  null,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  false,
  true,
  true,
  d.sort_order,
  'withdraw'::public.bundle_kind
from data d
join public.categories c on lower(btrim(c.name)) = 'prepare'
where not exists (
  select 1 from public.items i where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- Barang yang sudah ada: pastikan jenis dan statusnya benar.
update public.items
set bundle_kind = 'withdraw',
    is_sellable = true,
    is_active = true,
    unit = 'paket'::public.item_unit
where lower(btrim(name)) in ('paket python', 'paket smg mk2', 'full set');

-- ------------------------------------------------------------
-- 3. Isi paket
-- ------------------------------------------------------------
delete from public.item_bundle_contents bc
using public.items b
where bc.bundle_item_id = b.id
  and lower(btrim(b.name)) in ('paket python', 'paket smg mk2', 'full set');

with contents (bundle_name, component_name, quantity) as (
  values
    -- PAKET PYTHON
    ('PAKET PYTHON', 'PYTHON', 1),
    ('PAKET PYTHON', 'Peluru .44 Magnum', 50),
    ('PAKET PYTHON', 'Medium Armor', 2),
    -- PAKET SMG MK2
    ('PAKET SMG MK2', 'SMG MK2', 1),
    ('PAKET SMG MK2', 'Peluru 9mm', 150),
    ('PAKET SMG MK2', 'Medium Armor', 2),
    -- FULL SET
    ('FULL SET', 'PYTHON', 1),
    ('FULL SET', 'Peluru .44 Magnum', 50),
    ('FULL SET', 'Medium Armor', 2),
    ('FULL SET', 'SMG MK2', 1),
    ('FULL SET', 'Peluru 9mm', 150)
)
insert into public.item_bundle_contents (
  bundle_item_id, component_item_id, quantity
)
select b.id, c.id, k.quantity
from contents k
join public.items b on lower(btrim(b.name)) = lower(btrim(k.bundle_name))
join public.items c on lower(btrim(c.name)) = lower(btrim(k.component_name))
on conflict (bundle_item_id, component_item_id) do update
set quantity = excluded.quantity;

-- ------------------------------------------------------------
-- 4. Harga paket = jumlah harga komponen
-- Hanya diisi bila seluruh komponen punya harga; harga yang sudah
-- diatur manual tidak ditimpa.
-- ------------------------------------------------------------
with totals as (
  select
    bc.bundle_item_id,
    case
      when bool_and(c.sell_price is not null)
        then sum(
          c.sell_price * bc.quantity
            / public.item_pack_size(c.pack_contents)
        )
      else null
    end as total_bersih,
    case
      when bool_and(c.sell_price_kotor is not null)
        then sum(
          c.sell_price_kotor * bc.quantity
            / public.item_pack_size(c.pack_contents)
        )
      else null
    end as total_kotor
  from public.item_bundle_contents bc
  join public.items c on c.id = bc.component_item_id
  group by bc.bundle_item_id
)
update public.items i
set sell_price = t.total_bersih,
    sell_price_kotor = t.total_kotor
from totals t
join public.items b on b.id = t.bundle_item_id
where i.id = b.id
  and b.bundle_kind = 'withdraw'
  and i.sell_price is null;

-- ------------------------------------------------------------
-- 5. Kolom penghubung di order_items
-- Satu baris order_items mewakili satu paket; komponennya
-- diperluas saat cadangan dan ACC dihitung.
-- ------------------------------------------------------------
alter table public.order_items
  add column if not exists bundle_item_id uuid
    references public.items (id) on delete restrict;

create index if not exists order_items_bundle_idx
  on public.order_items (bundle_item_id)
  where bundle_item_id is not null;

-- ------------------------------------------------------------
-- 6. View stok: sertakan jenis paket
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  public.item_pack_size(i.pack_contents) as pack_size,
  coalesce(m.total, 0)::integer as physical_pcs,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_pcs,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)::numeric
        / public.item_pack_size(i.pack_contents)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle,
  i.bundle_kind
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select item_id, sum(quantity) as total
  from (
    -- Order barang biasa.
    select oi.item_id, oi.quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and oi.bundle_item_id is null
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select bc.component_item_id as item_id,
           oi.quantity * bc.quantity as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
  ) expanded
  group by item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003400_withdraw_bundles.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003500_withdraw_bundles_rpc.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — RPC Paket Withdraw
-- 0035: cadangan stok, pembuatan order, dan ACC order mengerti
-- paket withdraw.
--
-- Satu baris order_items boleh mewakili satu paket
-- (`bundle_item_id` terisi). Cadangan dan pengurangan stok
-- dihitung dari komponennya, sehingga paket tidak perlu punya
-- stok sendiri.
-- ============================================================

-- ------------------------------------------------------------
-- 1. reserved_stock_of — paket dihitung pada komponen
-- ------------------------------------------------------------
create or replace function public.reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(q), 0)::integer
  from (
    -- Order barang biasa.
    select oi.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and oi.bundle_item_id is null
      and oi.item_id = p_item_id
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select oi.quantity * bc.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc
      on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and bc.component_item_id = p_item_id
  ) reserved;
$$;

revoke all on function public.reserved_stock_of(uuid) from public, anon;
grant execute on function public.reserved_stock_of(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. create_order — dukung paket withdraw
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'lunas'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_component record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_pack_size integer;
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'lunas');
  v_payment public.order_payment_status;
  -- Kebutuhan per barang (termasuk hasil pecahan paket).
  v_need jsonb := '{}'::jsonb;
  v_key text;
  v_qty integer;
  v_name text;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  -- Tahap 1: validasi tiap baris dan kumpulkan kebutuhan stok.
  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.pack_contents,
      i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable, i.bundle_kind
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if v_item.bundle_kind = 'withdraw' then
      if not exists (
        select 1
        from public.item_bundle_contents bc
        where bc.bundle_item_id = v_item.id
      ) then
        raise exception 'Paket "%" belum memiliki isi.', v_item.name
          using errcode = '22023';
      end if;

      for v_component in
        select bc.component_item_id, bc.quantity
        from public.item_bundle_contents bc
        where bc.bundle_item_id = v_item.id
      loop
        -- Kunci komponen agar perhitungan stok konsisten.
        perform 1
        from public.items
        where id = v_component.component_item_id
        for update;

        v_key := v_component.component_item_id::text;
        v_qty := coalesce((v_need ->> v_key)::integer, 0)
          + v_component.quantity * v_row.quantity;
        v_need := jsonb_set(v_need, array[v_key], to_jsonb(v_qty));
      end loop;
    else
      if not v_item.is_sellable then
        raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
          v_item.name
          using errcode = '22023';
      end if;

      v_key := v_row.item_id::text;
      v_qty := coalesce((v_need ->> v_key)::integer, 0) + v_row.quantity;
      v_need := jsonb_set(v_need, array[v_key], to_jsonb(v_qty));
    end if;
  end loop;

  -- Tahap 2: pastikan stok tiap barang cukup untuk seluruh kebutuhan.
  for v_key, v_qty in
    select key, value::integer from jsonb_each_text(v_need)
  loop
    select i.name into v_name from public.items i where i.id = v_key::uuid;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_key::uuid;

    v_reserved := public.reserved_stock_of(v_key::uuid)
      + public.crafting_reserved_stock_of(v_key::uuid);
    v_available := v_physical - v_reserved;

    if v_available < v_qty then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_name, greatest(v_available, 0), v_qty
        using errcode = '23514';
    end if;
  end loop;

  -- Tahap 3: susun baris order dan total.
  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    select
      i.id, i.name, i.unit, i.pack_contents,
      i.sell_price, i.sell_price_kotor,
      i.currency, i.bundle_kind
    into v_item
    from public.items i
    where i.id = v_row.item_id;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_pack_size := public.item_pack_size(v_item.pack_contents);
    v_subtotal := round(v_price * v_row.quantity / v_pack_size, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'pack_size', v_pack_size,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal,
      'bundle_item_id',
        case when v_item.bundle_kind = 'withdraw' then v_item.id::text else null end
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path, payment_status
  )
  values (
    v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof, v_payment
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal, bundle_item_id
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric,
    nullif(line ->> 'bundle_item_id', '')::uuid
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'payment_status', v_payment,
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text)
  from public, anon;
grant execute on function public.create_order(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 3. decide_order — ACC paket mengurangi stok komponen
-- ------------------------------------------------------------
create or replace function public.decide_order(
  p_order_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_before jsonb;
  v_after jsonb;
  v_item record;
  v_component record;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau order yang dapat memproses order.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.status <> 'menunggu' then
    raise exception 'Order ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_order.user_id = v_actor then
    raise exception 'Tidak dapat memproses order sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_order);

  if p_approve then
    update public.orders
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_order_id;

    -- Status sudah berubah, jadi reservasi order ini otomatis lepas.
    -- Stok fisik baru dikurangi di sini.
    for v_item in
      select item_id, item_name, quantity, bundle_item_id
      from public.order_items
      where order_id = p_order_id
      order by item_id
    loop
      if v_item.bundle_item_id is null then
        insert into public.stock_movements (
          item_id, movement_type, quantity, reference_id, actor_id, note
        )
        values (
          v_item.item_id,
          'order',
          -v_item.quantity,
          p_order_id,
          v_actor,
          'ACC order'
        );
      else
        -- Paket: kurangi stok tiap komponen.
        for v_component in
          select bc.component_item_id, bc.quantity
          from public.item_bundle_contents bc
          where bc.bundle_item_id = v_item.bundle_item_id
        loop
          insert into public.stock_movements (
            item_id, movement_type, quantity, reference_id, actor_id, note
          )
          values (
            v_component.component_item_id,
            'order',
            -(v_component.quantity * v_item.quantity),
            p_order_id,
            v_actor,
            'ACC ' || v_item.item_name
          );
        end loop;
      end if;
    end loop;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.orders
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_order_id;
  end if;

  select to_jsonb(o) into v_after from public.orders o where o.id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'order.approve' else 'order.reject' end,
    'orders',
    p_order_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_order(uuid, boolean, text) from public, anon;
grant execute on function public.decide_order(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003500_withdraw_bundles_rpc.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003600_ammo_images_fix.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Perbaikan Ikon Amunisi
-- 0036: gambar Peluru .44 Magnum dan Peluru .22 Long Rifle
--        tertukar.
--
-- Migrasi 0029 memasang `ammo-da.webp` pada Peluru .44 Magnum.
-- Berkas itu ternyata berisi kotak amunisi senapan (.30 Carbine),
-- bukan peluru revolver, sehingga .44 Magnum tampil sebagai
-- amunisi senapan sementara .22 Long Rifle tidak punya ikon.
--
-- Perbaikan:
--   Peluru .44 Magnum     → 44magnum-ammo.webp   (ikon lama, benar)
--   Peluru .22 Long Rifle → ammo-22longrifle.webp (ikon senapan)
--
-- `ammo-da.webp` kini berisi salinan ikon .44 Magnum yang benar,
-- sehingga database yang belum menjalankan migrasi ini pun tidak
-- menampilkan gambar rusak. Berkas itu bisa dihapus setelah semua
-- lingkungan memakai pemetaan baru.
--
-- Berbeda dari 0017, migrasi ini menimpa path lama karena memang
-- memperbaiki pemetaan yang salah. Idempoten: aman dijalankan
-- berulang.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    ('Peluru .44 Magnum', '44magnum-ammo.webp'),
    ('Peluru .22 Long Rifle', 'ammo-22longrifle.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name));

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003600_ammo_images_fix.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003700_craft_actual_output.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Laporan Hasil Crafting
-- 0036: pengajuan dilakukan SETELAH crafting di dalam game.
--
-- Alasan
--   Resep hanya template bahan. Hasil crafting di dalam game
--   tidak menentu: bisa gagal, dan bahan tetap terpakai. Karena
--   itu jumlah hasil tidak boleh dihitung otomatis dari resep,
--   melainkan dilaporkan anggota setelah crafting selesai.
--
-- Alur baru
--   1. Anggota crafting di dalam game (bahan sudah terpakai,
--      hasil sebagian atau seluruhnya gagal).
--   2. Anggota mengirim laporan: resep, jumlah percobaan craft,
--      dan HASIL NYATA yang diperoleh (boleh 0).
--   3. Selama menunggu, bahan tetap dicadangkan agar stok yang
--      sudah terpakai di game tidak bisa diambil orang lain.
--   4. Waka/Oyabun memverifikasi. Bahan dipotong dan hasil nyata
--      masuk stok dalam satu transaksi.
--
-- Kolom baru
--   crafting_requests.actual_output_quantity
--     Jumlah hasil nyata. NULL hanya untuk baris lama; laporan
--     baru selalu mengisinya. Nilai 0 berarti semua gagal.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom hasil nyata
-- ------------------------------------------------------------
alter table public.crafting_requests
  add column if not exists actual_output_quantity integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'crafting_requests_actual_output_check'
      and conrelid = 'public.crafting_requests'::regclass
  ) then
    alter table public.crafting_requests
      add constraint crafting_requests_actual_output_check
      check (actual_output_quantity is null or actual_output_quantity >= 0);
  end if;
end
$$;

comment on column public.crafting_requests.actual_output_quantity is
  'Hasil nyata hasil crafting di dalam game. 0 berarti semua percobaan gagal.';

-- ------------------------------------------------------------
-- 2. submit_crafting — menerima hasil nyata
--
-- Tanda tangan lama (3 argumen) dihapus agar tidak ada dua
-- versi fungsi dengan nama sama.
-- ------------------------------------------------------------
drop function if exists public.submit_crafting(uuid, integer, text);

create or replace function public.submit_crafting(
  p_recipe_id uuid,
  p_batches integer,
  p_note text default null,
  p_actual_output integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_recipe public.crafting_recipes;
  v_output public.items;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_required integer;
  v_output_quantity integer;
  v_actual integer;
  v_request_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim laporan crafting.'
      using errcode = '42501';
  end if;

  if p_batches is null or p_batches <= 0 or p_batches > 999 then
    raise exception 'Jumlah percobaan craft harus antara 1 dan 999.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  select * into v_recipe
  from public.crafting_recipes
  where id = p_recipe_id
  for update;

  if not found then
    raise exception 'Resep crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if not v_recipe.is_active then
    raise exception 'Resep "%" sedang tidak aktif.', v_recipe.name
      using errcode = '22023';
  end if;

  -- Perkiraan hasil bila semua percobaan berhasil.
  v_output_quantity := v_recipe.output_quantity * p_batches;

  if v_output_quantity > 999999 then
    raise exception 'Perkiraan hasil crafting melebihi batas wajar.'
      using errcode = '22023';
  end if;

  -- Hasil nyata wajib diisi. Bila tidak dikirim, pakai perkiraan agar
  -- klien lama tetap berfungsi.
  v_actual := coalesce(p_actual_output, v_output_quantity);

  if v_actual < 0 then
    raise exception 'Hasil jadi tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if v_actual > 999999 then
    raise exception 'Hasil jadi melebihi batas wajar.'
      using errcode = '22023';
  end if;

  if v_actual = 0 and v_note is null then
    raise exception 'Bila semua percobaan gagal, isi catatan agar peninjau tahu penyebabnya.'
      using errcode = '22023';
  end if;

  select * into v_output
  from public.items
  where id = v_recipe.output_item_id;

  if not found then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  for v_row in
    select cri.item_id, cri.quantity
    from public.crafting_recipe_ingredients cri
    where cri.recipe_id = p_recipe_id
    order by cri.item_id
  loop
    -- Kunci baris bahan agar dua laporan serentak diproses berurutan.
    select i.id, i.name into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_required := v_row.quantity * p_batches;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_required then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
        v_item.name, greatest(v_available, 0), v_required
        using errcode = '23514';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_required
    );
  end loop;

  insert into public.crafting_requests (
    user_id, recipe_id, recipe_name,
    output_item_id, output_item_name, output_unit, output_quantity,
    actual_output_quantity, batches, status, note
  )
  values (
    v_actor, v_recipe.id, v_recipe.name,
    v_recipe.output_item_id, v_output.name, v_output.unit, v_output_quantity,
    v_actual, p_batches, 'menunggu', v_note
  )
  returning id into v_request_id;

  insert into public.crafting_request_items (
    request_id, item_id, item_name, unit, quantity
  )
  select
    v_request_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    i.unit,
    (line ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) as line
  join public.items i on i.id = (line ->> 'item_id')::uuid;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'crafting.submit',
    'crafting_requests',
    v_request_id,
    null,
    jsonb_build_object(
      'recipe_id', v_recipe.id,
      'recipe_name', v_recipe.name,
      'batches', p_batches,
      'output_item', v_output.name,
      'expected_output', v_output_quantity,
      'actual_output', v_actual,
      'status', 'menunggu',
      'ingredients', v_lines,
      'note', v_note
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_crafting(uuid, integer, text, integer)
  from public, anon;
grant execute on function public.submit_crafting(uuid, integer, text, integer)
  to authenticated;

-- ------------------------------------------------------------
-- 3. decide_crafting — stok masuk sebesar hasil NYATA
--
-- Bahan tetap dipotong seluruhnya (bahan sudah terpakai di game
-- walau crafting gagal). Hasil 0 tidak membuat baris stok baru.
-- ------------------------------------------------------------
create or replace function public.decide_crafting(
  p_request_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.crafting_requests;
  v_item record;
  v_output public.items;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actual integer;
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau yang dapat memproses laporan crafting.'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.crafting_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Laporan crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_request.status <> 'menunggu' then
    raise exception 'Laporan crafting ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_request.user_id = v_actor then
    raise exception 'Tidak dapat memproses laporan crafting sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_request);

  if p_approve then
    -- Status berubah lebih dulu agar reservasi laporan ini lepas
    -- sebelum stok fisik dipotong.
    update public.crafting_requests
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_request_id;

    for v_item in
      select cri.item_id, cri.item_name, cri.quantity
      from public.crafting_request_items cri
      where cri.request_id = p_request_id
      order by cri.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_item.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_item.item_id;

      v_reserved := public.reserved_stock_of(v_item.item_id)
        + public.crafting_reserved_stock_of(v_item.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_item.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.item_name, greatest(v_available, 0), v_item.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_item.item_id,
        'crafting_withdraw',
        -v_item.quantity,
        p_request_id,
        v_actor,
        'Bahan crafting: ' || v_request.recipe_name
      );
    end loop;

    select * into v_output
    from public.items
    where id = v_request.output_item_id
    for update;

    if not found then
      raise exception 'Barang hasil crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    -- Hasil nyata; baris lama tanpa kolom ini memakai perkiraan.
    v_actual := coalesce(
      v_request.actual_output_quantity,
      v_request.output_quantity
    );

    if v_actual > 0 then
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_request.output_item_id,
        'crafting_deposit',
        v_actual,
        p_request_id,
        v_actor,
        case
          when v_actual = v_request.output_quantity
            then 'Hasil crafting: ' || v_request.recipe_name
          else 'Hasil crafting: ' || v_request.recipe_name
            || ' (' || v_actual || ' dari perkiraan '
            || v_request.output_quantity || ')'
        end
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.crafting_requests
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_request_id;
  end if;

  select to_jsonb(cr) into v_after
  from public.crafting_requests cr
  where cr.id = p_request_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'crafting.approve' else 'crafting.reject' end,
    'crafting_requests',
    p_request_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_crafting(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_crafting(uuid, boolean, text)
  to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003700_craft_actual_output.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003800_business_deals.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Bisnis antar kelompok (0038)
--
-- Menu Bisnis mencatat pertukaran barang kategori Barang Haram
-- dengan kelompok lain. Satu transaksi punya dua arah:
--   keluar — barang yang kita serahkan
--   masuk  — barang yang kita terima
--
-- Contoh: 1.000 Pcs Paketan Singkong + 1.000 Pcs Paketan Borax
-- keluar, lalu 2.000 Pcs Paketan Jamur masuk.
--
-- Alur:
--   1. Anggota mengajukan transaksi (mitra, barang keluar/masuk).
--   2. Barang keluar langsung DICADANGKAN selama menunggu, agar
--      tidak dipakai order atau crafting lain.
--   3. Waka/Oyabun memverifikasi. Saat disetujui, stok keluar
--      dipotong dan stok masuk ditambahkan dalam satu transaksi.
--   4. Penolakan atau pembatalan melepas cadangan.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tipe
-- ------------------------------------------------------------
do $$
begin
  create type public.business_deal_status as enum (
    'menunggu', 'disetujui', 'ditolak', 'dibatalkan'
  );
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.business_direction as enum ('keluar', 'masuk');
exception
  when duplicate_object then null;
end
$$;

-- Jenis pergerakan stok baru. Ditulis di luar blok DO karena
-- ALTER TYPE ... ADD VALUE tidak boleh di dalam blok.
alter type public.stock_movement_type add value if not exists 'business_out';
alter type public.stock_movement_type add value if not exists 'business_in';

-- ------------------------------------------------------------
-- 2. Tabel
-- ------------------------------------------------------------
create table if not exists public.business_deals (
  id uuid primary key default gen_random_uuid(),
  partner_name text not null
    check (char_length(btrim(partner_name)) between 2 and 80),
  note text,
  status public.business_deal_status not null default 'menunggu',
  user_id uuid not null references public.profiles (id) on delete restrict,
  processed_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_deals_user_idx
  on public.business_deals (user_id, created_at desc);

create index if not exists business_deals_status_idx
  on public.business_deals (status, created_at desc);

drop trigger if exists business_deals_set_updated_at on public.business_deals;
create trigger business_deals_set_updated_at
before update on public.business_deals
for each row execute function public.set_updated_at();

-- Snapshot nama, satuan, dan harga saat transaksi dibuat agar
-- riwayat tidak berubah ketika katalog diperbarui.
create table if not exists public.business_deal_items (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.business_deals (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  item_name text not null,
  unit public.item_unit not null default 'pcs',
  direction public.business_direction not null,
  quantity integer not null check (quantity > 0),
  -- Harga per pcs saat transaksi dibuat (boleh kosong).
  unit_price numeric(14, 2)
    check (unit_price is null or unit_price >= 0),
  created_at timestamptz not null default now()
);

create index if not exists business_deal_items_deal_idx
  on public.business_deal_items (deal_id);

create index if not exists business_deal_items_item_idx
  on public.business_deal_items (item_id);

-- ------------------------------------------------------------
-- 3. Cadangan stok barang keluar
-- ------------------------------------------------------------
create or replace function public.business_reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(bi.quantity), 0)::integer
  from public.business_deal_items bi
  join public.business_deals bd on bd.id = bi.deal_id
  where bi.item_id = p_item_id
    and bi.direction = 'keluar'
    and bd.status = 'menunggu';
$$;

revoke all on function public.business_reserved_stock_of(uuid)
  from public, anon;
grant execute on function public.business_reserved_stock_of(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 4. reserved_stock_of — sertakan cadangan bisnis
--
-- Seluruh pemeriksaan ketersediaan (create_order, submit_crafting,
-- guard stok) memakai fungsi ini, sehingga cadangan bisnis ikut
-- dihitung tanpa mengubah satu per satu pemanggilnya.
-- ------------------------------------------------------------
create or replace function public.reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(q), 0)::integer
  from (
    -- Order barang biasa.
    select oi.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and oi.bundle_item_id is null
      and oi.item_id = p_item_id
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select oi.quantity * bc.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc
      on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and bc.component_item_id = p_item_id
    union all
    -- Bisnis: barang keluar yang masih menunggu verifikasi.
    select bi.quantity as q
    from public.business_deal_items bi
    join public.business_deals bd on bd.id = bi.deal_id
    where bd.status = 'menunggu'
      and bi.direction = 'keluar'
      and bi.item_id = p_item_id
  ) reserved;
$$;

revoke all on function public.reserved_stock_of(uuid) from public, anon;
grant execute on function public.reserved_stock_of(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 5. View stok — cadangan bisnis ikut mengurangi ketersediaan
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  public.item_pack_size(i.pack_contents) as pack_size,
  coalesce(m.total, 0)::integer as physical_pcs,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_pcs,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)::numeric
        / public.item_pack_size(i.pack_contents)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle,
  i.bundle_kind
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select item_id, sum(quantity) as total
  from (
    -- Order barang biasa.
    select oi.item_id, oi.quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and oi.bundle_item_id is null
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select bc.component_item_id as item_id,
           oi.quantity * bc.quantity as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
    union all
    -- Bisnis: barang keluar yang masih menunggu.
    select bi.item_id, bi.quantity
    from public.business_deal_items bi
    join public.business_deals bd on bd.id = bi.deal_id
    where bd.status = 'menunggu'
      and bi.direction = 'keluar'
  ) expanded
  group by item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- 6. submit_business_deal — anggota mengajukan transaksi
-- ------------------------------------------------------------
create or replace function public.submit_business_deal(
  p_partner_name text,
  p_out jsonb,
  p_in jsonb,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_partner text := btrim(coalesce(p_partner_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_out jsonb := coalesce(p_out, '[]'::jsonb);
  v_in jsonb := coalesce(p_in, '[]'::jsonb);
  v_deal_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_price numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mencatat transaksi bisnis.'
      using errcode = '42501';
  end if;

  if char_length(v_partner) < 2 or char_length(v_partner) > 80 then
    raise exception 'Nama kelompok mitra harus 2–80 karakter.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_out) <> 'array' or jsonb_typeof(v_in) <> 'array' then
    raise exception 'Daftar barang tidak valid.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) + jsonb_array_length(v_in) = 0 then
    raise exception 'Isi minimal satu barang keluar atau masuk.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) > 20 or jsonb_array_length(v_in) > 20 then
    raise exception 'Satu transaksi maksimal 20 jenis barang per arah.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      'keluar'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_out) as entry
    group by 1
    union all
    select
      (entry ->> 'item_id')::uuid as item_id,
      'masuk'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_in) as entry
    group by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada transaksi tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua transaksi serentak tidak mengambil
    -- stok yang sama.
    select
      i.id, i.name, i.unit, i.is_active, i.pack_contents,
      i.deposit_price, i.sell_price, i.sell_price_kotor,
      c.name as category_name
    into v_item
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = v_row.item_id
    for update of i;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sedang tidak aktif.', v_item.name
        using errcode = '22023';
    end if;

    -- Menu Bisnis khusus Barang Haram. Kategori dicocokkan tanpa
    -- memandang huruf besar/kecil agar tetap jalan bila nama diubah.
    if lower(btrim(v_item.category_name)) <> 'barang haram' then
      raise exception 'Menu Bisnis hanya untuk barang kategori Barang Haram.'
        using errcode = '22023';
    end if;

    -- Paket tidak punya stok sendiri: stoknya milik komponen. Memilih paket
    -- akan membuat stok hantu, jadi arahkan ke komponennya.
    if exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_item.id
    ) then
      raise exception 'Paket "%" tidak punya stok sendiri. Pilih barang komponennya.',
        v_item.name
        using errcode = '22023';
    end if;

    -- Harga per pcs saat ini, dipakai sebagai pembanding nilai barter.
    v_price := null;
    if coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor) is not null then
      v_price := round(
        coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor)
          / public.item_pack_size(v_item.pack_contents),
        2
      );
    end if;

    if v_row.direction = 'keluar' then
      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_row.item_id;

      v_reserved := public.reserved_stock_of(v_row.item_id)
        + public.crafting_reserved_stock_of(v_row.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_row.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.name, greatest(v_available, 0), v_row.quantity
          using errcode = '23514';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit,
      'direction', v_row.direction,
      'quantity', v_row.quantity,
      'unit_price', v_price
    );
  end loop;

  insert into public.business_deals (partner_name, note, user_id)
  values (v_partner, v_note, v_actor)
  returning id into v_deal_id;

  insert into public.business_deal_items (
    deal_id, item_id, item_name, unit, direction, quantity, unit_price
  )
  select
    v_deal_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'direction')::public.business_direction,
    (line ->> 'quantity')::integer,
    nullif(line ->> 'unit_price', '')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.submit',
    'business_deals',
    v_deal_id,
    null,
    jsonb_build_object(
      'partner_name', v_partner,
      'note', v_note,
      'status', 'menunggu',
      'items', v_lines
    )
  );

  return v_deal_id;
end;
$$;

revoke all on function public.submit_business_deal(text, jsonb, jsonb, text)
  from public, anon;
grant execute on function public.submit_business_deal(text, jsonb, jsonb, text)
  to authenticated;

-- ------------------------------------------------------------
-- 7. decide_business_deal — ACC / tolak transaksi
-- ACC: barang keluar dipotong, barang masuk ditambahkan.
-- ------------------------------------------------------------
create or replace function public.decide_business_deal(
  p_deal_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deal public.business_deals;
  v_line record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat memproses transaksi bisnis.'
      using errcode = '42501';
  end if;

  if not public.has_permission('orders.review') then
    raise exception 'Kamu tidak memiliki izin menyetujui transaksi bisnis.'
      using errcode = '42501';
  end if;

  select * into v_deal
  from public.business_deals
  where id = p_deal_id
  for update;

  if not found then
    raise exception 'Transaksi bisnis tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deal.status <> 'menunggu' then
    raise exception 'Transaksi bisnis ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deal.user_id = v_actor then
    raise exception 'Tidak dapat memproses transaksi sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_deal);

  if p_approve then
    -- Status berubah lebih dulu agar cadangan transaksi ini lepas
    -- sebelum stok fisik dipotong.
    update public.business_deals
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_deal_id;

    -- Barang keluar: potong stok.
    for v_line in
      select bi.item_id, bi.item_name, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'keluar'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_line.item_id;

      v_reserved := public.reserved_stock_of(v_line.item_id)
        + public.crafting_reserved_stock_of(v_line.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_line.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_line.item_name, greatest(v_available, 0), v_line.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_out',
        -v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis keluar ke ' || v_deal.partner_name
      );
    end loop;

    -- Barang masuk: tambah stok.
    for v_line in
      select bi.item_id, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'masuk'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_in',
        v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis masuk dari ' || v_deal.partner_name
      );
    end loop;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.business_deals
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deal_id;
  end if;

  select to_jsonb(bd) into v_after
  from public.business_deals bd
  where bd.id = p_deal_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'business.approve' else 'business.reject' end,
    'business_deals',
    p_deal_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_business_deal(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_business_deal(uuid, boolean, text)
  to authenticated;

-- ------------------------------------------------------------
-- 8. cancel_business_deal — pemilik membatalkan
-- ------------------------------------------------------------
create or replace function public.cancel_business_deal(p_deal_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deal public.business_deals;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_deal
  from public.business_deals
  where id = p_deal_id
  for update;

  if not found then
    raise exception 'Transaksi bisnis tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deal.user_id <> v_actor then
    raise exception 'Hanya pembuat transaksi yang dapat membatalkan.'
      using errcode = '42501';
  end if;

  if v_deal.status <> 'menunggu' then
    raise exception 'Transaksi ini sudah diproses dan tidak dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_deal);

  update public.business_deals
  set status = 'dibatalkan'
  where id = p_deal_id;

  select to_jsonb(bd) into v_after
  from public.business_deals bd
  where bd.id = p_deal_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.cancel',
    'business_deals',
    p_deal_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.cancel_business_deal(uuid) from public, anon;
grant execute on function public.cancel_business_deal(uuid) to authenticated;

-- ------------------------------------------------------------
-- 9. RLS
-- ------------------------------------------------------------
alter table public.business_deals enable row level security;
alter table public.business_deal_items enable row level security;

revoke all on public.business_deals from anon;
revoke all on public.business_deal_items from anon;

grant select on public.business_deals to authenticated;
grant select on public.business_deal_items to authenticated;

grant all privileges on public.business_deals to service_role;
grant all privileges on public.business_deal_items to service_role;

drop policy if exists "business_deals_select_own" on public.business_deals;
create policy "business_deals_select_own"
on public.business_deals for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "business_deals_select_review" on public.business_deals;
create policy "business_deals_select_review"
on public.business_deals for select
to authenticated
using (public.has_permission('orders.review'));

drop policy if exists "business_deal_items_select" on public.business_deal_items;
create policy "business_deal_items_select"
on public.business_deal_items for select
to authenticated
using (
  exists (
    select 1
    from public.business_deals bd
    where bd.id = business_deal_items.deal_id
      and (
        bd.user_id = (select auth.uid())
        or public.has_permission('orders.review')
      )
  )
);

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003800_business_deals.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210003900_bundle_price_sync.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Sinkronisasi Harga Paket Withdraw
-- 0039: harga paket dihitung ulang saat harga komponen berubah
--
-- Migrasi 0034 menghitung harga paket sekali saja. Akibatnya, bila
-- harga komponen yang tadinya kosong (mis. Peluru 9mm) baru diisi
-- kemudian, PAKET SMG MK2 dan FULL SET tetap tanpa harga dan tidak
-- bisa di-withdraw.
--
-- Migrasi ini menjadikan harga komponen sebagai satu-satunya sumber
-- kebenaran untuk paket withdraw:
--
--   * Fungsi `recompute_bundle_prices()` menghitung ulang harga
--     seluruh paket withdraw dari komponennya.
--   * Trigger pada `items` dan `item_bundle_contents` memanggilnya
--     otomatis ketika harga komponen atau isi paket berubah.
--   * Bila ada komponen tanpa harga, harga paket dikosongkan agar
--     withdraw ditolak dengan pesan yang jelas, bukan memakai angka
--     lama yang sudah tidak berlaku.
--
-- Perubahan perilaku: harga paket withdraw tidak lagi dapat diubah
-- manual lewat Kelola Barang — nilai yang diisi akan ditimpa pada
-- perubahan komponen berikutnya. Untuk mengubah harga paket, ubah
-- harga komponennya.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Hitung ulang harga paket withdraw
--    p_bundle_ids = null berarti seluruh paket withdraw.
-- ------------------------------------------------------------
create or replace function public.recompute_bundle_prices(
  p_bundle_ids uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
begin
  with totals as (
    select
      bc.bundle_item_id,
      case
        when bool_and(c.sell_price is not null)
          then round(
            sum(c.sell_price * bc.quantity / public.item_pack_size(c.pack_contents)),
            2
          )
        else null
      end as total_bersih,
      case
        when bool_and(c.sell_price_kotor is not null)
          then round(
            sum(c.sell_price_kotor * bc.quantity / public.item_pack_size(c.pack_contents)),
            2
          )
        else null
      end as total_kotor
    from public.item_bundle_contents bc
    join public.items c on c.id = bc.component_item_id
    where p_bundle_ids is null
       or bc.bundle_item_id = any (p_bundle_ids)
    group by bc.bundle_item_id
  )
  update public.items i
  set sell_price = t.total_bersih,
      sell_price_kotor = t.total_kotor
  from totals t
  where i.id = t.bundle_item_id
    and i.bundle_kind = 'withdraw'
    and (
      i.sell_price is distinct from t.total_bersih
      or i.sell_price_kotor is distinct from t.total_kotor
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.recompute_bundle_prices(uuid[]) from public, anon;
grant execute on function public.recompute_bundle_prices(uuid[]) to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Trigger: harga komponen berubah
--    Paket withdraw sendiri dilewati agar tidak memicu perulangan.
-- ------------------------------------------------------------
create or replace function public.sync_bundle_price_from_component()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  -- Paket withdraw tidak pernah menjadi komponen paket lain. Keluar lebih
  -- awal mencegah perulangan saat fungsi ini sendiri menulis harga paket.
  if new.bundle_kind = 'withdraw' then
    return null;
  end if;

  select array_agg(distinct bc.bundle_item_id)
  into v_ids
  from public.item_bundle_contents bc
  join public.items b on b.id = bc.bundle_item_id
  where bc.component_item_id = new.id
    and b.bundle_kind = 'withdraw';

  if v_ids is not null then
    perform public.recompute_bundle_prices(v_ids);
  end if;

  return null;
end;
$$;

drop trigger if exists items_sync_bundle_price on public.items;
create trigger items_sync_bundle_price
after update of sell_price, sell_price_kotor on public.items
for each row execute function public.sync_bundle_price_from_component();

-- ------------------------------------------------------------
-- 3. Trigger: isi paket berubah (tambah/ubah/hapus komponen)
-- ------------------------------------------------------------
create or replace function public.sync_bundle_price_from_contents()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recompute_bundle_prices(array[old.bundle_item_id]);
  else
    perform public.recompute_bundle_prices(array[new.bundle_item_id]);
  end if;

  return null;
end;
$$;

drop trigger if exists bundle_contents_sync_price on public.item_bundle_contents;
create trigger bundle_contents_sync_price
after insert or update or delete on public.item_bundle_contents
for each row execute function public.sync_bundle_price_from_contents();

-- ------------------------------------------------------------
-- 4. Hitung ulang seluruh paket sekarang
-- ------------------------------------------------------------
select public.recompute_bundle_prices(null);

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210003900_bundle_price_sync.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004000_peluru_9mm_price.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Harga Peluru 9mm
-- 0040: isi harga Uang Putih Peluru 9mm
--
-- Peluru 9mm sebelumnya tanpa harga, sehingga PAKET SMG MK2 dan
-- FULL SET tidak dapat di-withdraw ("Harga belum ditentukan").
-- Harga ditetapkan Rp1.000 per pcs.
--
-- Penjagaan `sell_price is null` membuat migrasi ini hanya mengisi
-- harga yang masih kosong: bila pengelola mengubahnya kemudian,
-- menjalankan ulang apply_all.sql tidak menimpa harga baru itu.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

update public.items
set sell_price = 1000
where lower(btrim(name)) = lower('Peluru 9mm')
  and sell_price is null;

-- Samakan dengan aturan seed (migrasi 0008): harga setor awal mengikuti
-- harga jual bila masih kosong. Paket withdraw dilewati karena bukan
-- barang setoran.
update public.items
set deposit_price = sell_price
where deposit_price is null
  and sell_price is not null
  and bundle_kind is distinct from 'withdraw';

-- Harga paket withdraw diturunkan otomatis oleh trigger migrasi 0039.
select public.recompute_bundle_prices(null);

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004000_peluru_9mm_price.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004100_business_item_scope.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Cakupan barang menu Bisnis (0041)
--
-- Sebelumnya seluruh kategori Barang Haram boleh dipakai, termasuk
-- Rolex dan bahan mentah. Yang sebenarnya dipertukarkan dengan
-- kelompok lain hanya tiga paketan olahan plus perlengkapan
-- Prepare dan Attachment.
--
-- Aturan baru:
--   Paketan Jamur, Paketan Singkong, Paketan Borax  (Barang Haram)
--   seluruh barang kategori Prepare                  (senjata, amunisi, vest)
--   seluruh barang kategori Attachment               (aksesori senjata)
--
-- Rolex dan bahan mentah Barang Haram tidak lagi muncul di pemilih
-- maupun diterima RPC.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. business_item_allowed — satu sumber kebenaran cakupan barang
--
-- Dipakai RPC dan bisa diuji langsung. Kategori dan nama dicocokkan
-- tanpa memandang huruf besar/kecil agar tetap jalan bila penulisan
-- di katalog berbeda.
-- ------------------------------------------------------------
create or replace function public.business_item_allowed(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = p_item_id
      and i.is_active
      and (
        -- Seluruh perlengkapan Prepare dan Attachment.
        lower(btrim(c.name)) in ('prepare', 'attachment')
        -- Tiga paketan olahan Barang Haram.
        or (
          lower(btrim(c.name)) = 'barang haram'
          and lower(btrim(i.name)) in (
            'paketan jamur', 'paketan singkong', 'paketan borax'
          )
        )
      )
  );
$$;

revoke all on function public.business_item_allowed(uuid) from public, anon;
grant execute on function public.business_item_allowed(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. submit_business_deal — memakai cakupan baru
-- ------------------------------------------------------------
create or replace function public.submit_business_deal(
  p_partner_name text,
  p_out jsonb,
  p_in jsonb,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_partner text := btrim(coalesce(p_partner_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_out jsonb := coalesce(p_out, '[]'::jsonb);
  v_in jsonb := coalesce(p_in, '[]'::jsonb);
  v_deal_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_price numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mencatat transaksi bisnis.'
      using errcode = '42501';
  end if;

  if char_length(v_partner) < 2 or char_length(v_partner) > 80 then
    raise exception 'Nama kelompok mitra harus 2–80 karakter.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_out) <> 'array' or jsonb_typeof(v_in) <> 'array' then
    raise exception 'Daftar barang tidak valid.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) + jsonb_array_length(v_in) = 0 then
    raise exception 'Isi minimal satu barang keluar atau masuk.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) > 20 or jsonb_array_length(v_in) > 20 then
    raise exception 'Satu transaksi maksimal 20 jenis barang per arah.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      'keluar'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_out) as entry
    group by 1
    union all
    select
      (entry ->> 'item_id')::uuid as item_id,
      'masuk'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_in) as entry
    group by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada transaksi tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua transaksi serentak tidak mengambil
    -- stok yang sama.
    select
      i.id, i.name, i.unit, i.is_active, i.pack_contents,
      i.deposit_price, i.sell_price, i.sell_price_kotor,
      c.name as category_name
    into v_item
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = v_row.item_id
    for update of i;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sedang tidak aktif.', v_item.name
        using errcode = '22023';
    end if;

    -- Cakupan menu Bisnis: tiga paketan olahan + seluruh Prepare
    -- dan Attachment.
    if not public.business_item_allowed(v_item.id) then
      raise exception 'Menu Bisnis hanya untuk Paketan Jamur, Paketan Singkong, Paketan Borax, serta barang Prepare dan Attachment.'
        using errcode = '22023';
    end if;

    -- Paket tidak punya stok sendiri: stoknya milik komponen. Memilih paket
    -- akan membuat stok hantu, jadi arahkan ke komponennya.
    if exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_item.id
    ) then
      raise exception 'Paket "%" tidak punya stok sendiri. Pilih barang komponennya.',
        v_item.name
        using errcode = '22023';
    end if;

    -- Harga per pcs saat ini, dipakai sebagai pembanding nilai barter.
    v_price := null;
    if coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor) is not null then
      v_price := round(
        coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor)
          / public.item_pack_size(v_item.pack_contents),
        2
      );
    end if;

    if v_row.direction = 'keluar' then
      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_row.item_id;

      v_reserved := public.reserved_stock_of(v_row.item_id)
        + public.crafting_reserved_stock_of(v_row.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_row.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.name, greatest(v_available, 0), v_row.quantity
          using errcode = '23514';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit,
      'direction', v_row.direction,
      'quantity', v_row.quantity,
      'unit_price', v_price
    );
  end loop;

  insert into public.business_deals (partner_name, note, user_id)
  values (v_partner, v_note, v_actor)
  returning id into v_deal_id;

  insert into public.business_deal_items (
    deal_id, item_id, item_name, unit, direction, quantity, unit_price
  )
  select
    v_deal_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'direction')::public.business_direction,
    (line ->> 'quantity')::integer,
    nullif(line ->> 'unit_price', '')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.submit',
    'business_deals',
    v_deal_id,
    null,
    jsonb_build_object(
      'partner_name', v_partner,
      'note', v_note,
      'status', 'menunggu',
      'items', v_lines
    )
  );

  return v_deal_id;
end;
$$;

revoke all on function public.submit_business_deal(text, jsonb, jsonb, text)
  from public, anon;
grant execute on function public.submit_business_deal(text, jsonb, jsonb, text)
  to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004100_business_item_scope.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004200_business_money.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Uang pada transaksi Bisnis (0042)
--
-- Sebelumnya Bisnis hanya mencatat barter barang. Kenyataannya
-- sebagian transaksi antar kelompok adalah jual-beli: kita
-- menyerahkan uang lalu menerima barang, atau sebaliknya.
--
-- Satu transaksi kini punya tiga kemungkinan:
--   barter        barang keluar  <-> barang masuk
--   pembelian     uang keluar    ->  barang masuk
--   penjualan     barang keluar  ->  uang masuk
-- Ketiganya boleh digabung (mis. barang + uang untuk menyeimbangkan).
--
-- Kolom baru pada business_deals:
--   money_direction  keluar = kita bayar, masuk = kita terima
--   money_currency   putih | merah (kode akun brankas uang)
--   money_amount     nominal, wajib > 0 bila diisi
--
-- Saat ACC, uang dicatat sebagai treasury_transactions berstatus
-- disetujui, sehingga saldo Uang Putih/Uang Merah ikut bergerak dan
-- muncul di halaman Transaksi. Tidak ada reservasi uang: saldo hanya
-- diperiksa saat pengajuan dan saat ACC.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom uang
-- ------------------------------------------------------------
alter table public.business_deals
  add column if not exists money_direction public.business_direction,
  add column if not exists money_currency public.treasury_account_code,
  add column if not exists money_amount numeric(14, 2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'business_deals_money_check'
      and conrelid = 'public.business_deals'::regclass
  ) then
    alter table public.business_deals
      add constraint business_deals_money_check check (
        (
          money_direction is null
          and money_currency is null
          and money_amount is null
        )
        or (
          money_direction is not null
          and money_currency is not null
          and money_amount is not null
          and money_amount > 0
        )
      );
  end if;
end
$$;

comment on column public.business_deals.money_direction is
  'keluar = organisasi membayar, masuk = organisasi menerima uang.';
comment on column public.business_deals.money_currency is
  'Akun brankas uang: putih atau merah.';
comment on column public.business_deals.money_amount is
  'Nominal uang pada transaksi bisnis; null bila murni barter.';

-- ------------------------------------------------------------
-- 2. submit_business_deal — menerima bagian uang
--
-- Tanda tangan lama (4 argumen) dihapus agar PostgREST tidak punya
-- dua kandidat fungsi dengan nama sama.
-- ------------------------------------------------------------
drop function if exists public.submit_business_deal(text, jsonb, jsonb, text);

create or replace function public.submit_business_deal(
  p_partner_name text,
  p_out jsonb,
  p_in jsonb,
  p_note text default null,
  p_money_direction text default null,
  p_money_currency text default null,
  p_money_amount numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_partner text := btrim(coalesce(p_partner_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_out jsonb := coalesce(p_out, '[]'::jsonb);
  v_in jsonb := coalesce(p_in, '[]'::jsonb);
  v_money_direction_text text :=
    nullif(btrim(lower(coalesce(p_money_direction, ''))), '');
  v_money_currency_text text :=
    nullif(btrim(lower(coalesce(p_money_currency, ''))), '');
  v_money_direction public.business_direction;
  v_money_currency public.treasury_account_code;
  v_account_id uuid;
  v_balance numeric(14, 2);
  v_deal_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_price numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mencatat transaksi bisnis.'
      using errcode = '42501';
  end if;

  if char_length(v_partner) < 2 or char_length(v_partner) > 80 then
    raise exception 'Nama kelompok mitra harus 2–80 karakter.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_out) <> 'array' or jsonb_typeof(v_in) <> 'array' then
    raise exception 'Daftar barang tidak valid.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) + jsonb_array_length(v_in) = 0
     and p_money_amount is null then
    raise exception 'Isi minimal satu barang atau uang pada transaksi.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) > 20 or jsonb_array_length(v_in) > 20 then
    raise exception 'Satu transaksi maksimal 20 jenis barang per arah.'
      using errcode = '22023';
  end if;

  -- Bagian uang: ketiganya diisi atau ketiganya kosong.
  if p_money_amount is not null
     or v_money_direction_text is not null
     or v_money_currency_text is not null then
    if p_money_amount is null
       or v_money_direction_text is null
       or v_money_currency_text is null then
      raise exception 'Uang harus lengkap: arah, jenis, dan nominal.'
        using errcode = '22023';
    end if;

    if v_money_direction_text not in ('keluar', 'masuk') then
      raise exception 'Arah uang tidak valid.'
        using errcode = '22023';
    end if;

    if v_money_currency_text not in ('putih', 'merah') then
      raise exception 'Jenis uang harus Uang Putih atau Uang Merah.'
        using errcode = '22023';
    end if;

    if p_money_amount <= 0 then
      raise exception 'Nominal uang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if p_money_amount > 9999999999 then
      raise exception 'Nominal uang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    v_money_direction := v_money_direction_text::public.business_direction;
    v_money_currency := v_money_currency_text::public.treasury_account_code;

    select a.id into v_account_id
    from public.treasury_accounts a
    where a.code = v_money_currency;

    if not found then
      raise exception 'Akun brankas uang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    -- Uang keluar diperiksa sejak pengajuan agar anggota tidak
    -- menunggu verifikasi untuk transaksi yang pasti gagal.
    if v_money_direction = 'keluar' then
      v_balance := public.treasury_balance(v_account_id);
      if v_balance < p_money_amount then
        raise exception 'Saldo % tidak mencukupi: tersedia %, dibutuhkan %.',
          case when v_money_currency = 'putih' then 'Uang Putih' else 'Uang Merah' end,
          v_balance, p_money_amount
          using errcode = '23514';
      end if;
    end if;
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      'keluar'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_out) as entry
    group by 1
    union all
    select
      (entry ->> 'item_id')::uuid as item_id,
      'masuk'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_in) as entry
    group by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada transaksi tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua transaksi serentak tidak mengambil
    -- stok yang sama.
    select
      i.id, i.name, i.unit, i.is_active, i.pack_contents,
      i.deposit_price, i.sell_price, i.sell_price_kotor,
      c.name as category_name
    into v_item
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = v_row.item_id
    for update of i;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sedang tidak aktif.', v_item.name
        using errcode = '22023';
    end if;

    -- Cakupan menu Bisnis: tiga paketan olahan + seluruh Prepare
    -- dan Attachment.
    if not public.business_item_allowed(v_item.id) then
      raise exception 'Menu Bisnis hanya untuk Paketan Jamur, Paketan Singkong, Paketan Borax, serta barang Prepare dan Attachment.'
        using errcode = '22023';
    end if;

    -- Paket tidak punya stok sendiri: stoknya milik komponen. Memilih paket
    -- akan membuat stok hantu, jadi arahkan ke komponennya.
    if exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_item.id
    ) then
      raise exception 'Paket "%" tidak punya stok sendiri. Pilih barang komponennya.',
        v_item.name
        using errcode = '22023';
    end if;

    -- Harga per pcs saat ini, dipakai sebagai pembanding nilai barter.
    v_price := null;
    if coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor) is not null then
      v_price := round(
        coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor)
          / public.item_pack_size(v_item.pack_contents),
        2
      );
    end if;

    if v_row.direction = 'keluar' then
      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_row.item_id;

      v_reserved := public.reserved_stock_of(v_row.item_id)
        + public.crafting_reserved_stock_of(v_row.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_row.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.name, greatest(v_available, 0), v_row.quantity
          using errcode = '23514';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit,
      'direction', v_row.direction,
      'quantity', v_row.quantity,
      'unit_price', v_price
    );
  end loop;

  insert into public.business_deals (
    partner_name, note, user_id,
    money_direction, money_currency, money_amount
  )
  values (
    v_partner, v_note, v_actor,
    v_money_direction, v_money_currency, p_money_amount
  )
  returning id into v_deal_id;

  insert into public.business_deal_items (
    deal_id, item_id, item_name, unit, direction, quantity, unit_price
  )
  select
    v_deal_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'direction')::public.business_direction,
    (line ->> 'quantity')::integer,
    nullif(line ->> 'unit_price', '')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.submit',
    'business_deals',
    v_deal_id,
    null,
    jsonb_build_object(
      'partner_name', v_partner,
      'note', v_note,
      'status', 'menunggu',
      'money_direction', v_money_direction,
      'money_currency', v_money_currency,
      'money_amount', p_money_amount,
      'items', v_lines
    )
  );

  return v_deal_id;
end;
$$;

revoke all on function public.submit_business_deal(
  text, jsonb, jsonb, text, text, text, numeric
) from public, anon;
grant execute on function public.submit_business_deal(
  text, jsonb, jsonb, text, text, text, numeric
) to authenticated;

-- ------------------------------------------------------------
-- 3. decide_business_deal — ikut memindahkan uang
-- ------------------------------------------------------------
create or replace function public.decide_business_deal(
  p_deal_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deal public.business_deals;
  v_line record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_account_id uuid;
  v_balance numeric(14, 2);
  v_money_label text;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat memproses transaksi bisnis.'
      using errcode = '42501';
  end if;

  if not public.has_permission('orders.review') then
    raise exception 'Kamu tidak memiliki izin menyetujui transaksi bisnis.'
      using errcode = '42501';
  end if;

  select * into v_deal
  from public.business_deals
  where id = p_deal_id
  for update;

  if not found then
    raise exception 'Transaksi bisnis tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deal.status <> 'menunggu' then
    raise exception 'Transaksi bisnis ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deal.user_id = v_actor then
    raise exception 'Tidak dapat memproses transaksi sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_deal);

  if p_approve then
    -- Status berubah lebih dulu agar cadangan transaksi ini lepas
    -- sebelum stok fisik dipotong.
    update public.business_deals
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_deal_id;

    -- Barang keluar: potong stok.
    for v_line in
      select bi.item_id, bi.item_name, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'keluar'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_line.item_id;

      v_reserved := public.reserved_stock_of(v_line.item_id)
        + public.crafting_reserved_stock_of(v_line.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_line.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_line.item_name, greatest(v_available, 0), v_line.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_out',
        -v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis keluar ke ' || v_deal.partner_name
      );
    end loop;

    -- Barang masuk: tambah stok.
    for v_line in
      select bi.item_id, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'masuk'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_in',
        v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis masuk dari ' || v_deal.partner_name
      );
    end loop;

    -- Uang: catat ke brankas uang yang sesuai.
    if v_deal.money_amount is not null then
      select a.id into v_account_id
      from public.treasury_accounts a
      where a.code = v_deal.money_currency
      for update;

      if not found then
        raise exception 'Akun brankas uang tidak ditemukan.'
          using errcode = 'P0002';
      end if;

      v_money_label :=
        case when v_deal.money_currency = 'putih'
          then 'Uang Putih' else 'Uang Merah' end;

      if v_deal.money_direction = 'keluar' then
        v_balance := public.treasury_balance(v_account_id);
        if v_balance < v_deal.money_amount then
          raise exception 'Saldo % tidak mencukupi: tersedia %, dibutuhkan %.',
            v_money_label, v_balance, v_deal.money_amount
            using errcode = '23514';
        end if;
      end if;

      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at
      )
      values (
        v_account_id,
        case
          when v_deal.money_direction = 'keluar'
            then 'keluar'::public.treasury_transaction_type
          else 'masuk'::public.treasury_transaction_type
        end,
        'disetujui'::public.treasury_transaction_status,
        v_deal.money_amount,
        left(
          'Bisnis ' || v_money_label || ': ' || v_deal.partner_name,
          300
        ),
        left(p_deal_id::text, 100),
        v_actor,
        v_actor,
        now()
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.business_deals
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deal_id;
  end if;

  select to_jsonb(bd) into v_after
  from public.business_deals bd
  where bd.id = p_deal_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'business.approve' else 'business.reject' end,
    'business_deals',
    p_deal_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_business_deal(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_business_deal(uuid, boolean, text)
  to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004200_business_money.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004300_preorder.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Preorder Senjata
-- 0043: pesan senjata walau stok kosong, tanpa mencadangkan stok
--
-- Withdraw biasa menolak jumlah melebihi stok dan langsung
-- mencadangkan stok selama menunggu. Preorder berbeda:
--
--   * Barang boleh dipesan walau stok 0.
--   * Stok TIDAK dicadangkan, sehingga barang yang sama tetap
--     bisa diambil orang lain lewat withdraw biasa.
--   * Stok baru dipotong saat Waka menyetujui. Bila stok belum
--     cukup pada saat itu, ACC ditolak dengan pesan jelas agar
--     stok tidak menjadi negatif.
--
-- Penanda disimpan di dua tempat:
--   orders.is_preorder      — order ini memuat baris preorder
--   order_items.is_preorder — baris mana yang preorder
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom penanda
-- ------------------------------------------------------------
alter table public.orders
  add column if not exists is_preorder boolean not null default false;

alter table public.order_items
  add column if not exists is_preorder boolean not null default false;

create index if not exists orders_preorder_idx
  on public.orders (created_at desc)
  where is_preorder;

-- ------------------------------------------------------------
-- 2. reserved_stock_of — baris preorder tidak mencadangkan stok
-- ------------------------------------------------------------
create or replace function public.reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(q), 0)::integer
  from (
    -- Order barang biasa (bukan preorder).
    select oi.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and not oi.is_preorder
      and oi.bundle_item_id is null
      and oi.item_id = p_item_id
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select oi.quantity * bc.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc
      on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and not oi.is_preorder
      and bc.component_item_id = p_item_id
  ) reserved;
$$;

revoke all on function public.reserved_stock_of(uuid) from public, anon;
grant execute on function public.reserved_stock_of(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 3. create_order — terima penanda preorder per baris
-- ------------------------------------------------------------
drop function if exists public.create_order(jsonb, text, text, text);

create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'lunas'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_component record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_pack_size integer;
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'lunas');
  v_payment public.order_payment_status;
  -- Kebutuhan per barang (termasuk hasil pecahan paket). Preorder tidak masuk
  -- hitungan karena stoknya tidak dicadangkan.
  v_need jsonb := '{}'::jsonb;
  v_key text;
  v_qty integer;
  v_name text;
  v_has_preorder boolean := false;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  -- Tahap 1: validasi tiap baris dan kumpulkan kebutuhan stok.
  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      coalesce((entry ->> 'preorder')::boolean, false) as preorder,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2, 3
    order by 1, 2, 3
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.pack_contents,
      i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable, i.bundle_kind
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if v_row.preorder then
      v_has_preorder := true;

      -- Paket belum bisa dipesan tanpa stok: isinya bergantung komponen.
      if v_item.bundle_kind = 'withdraw' then
        raise exception 'Paket "%" tidak dapat dipesan lewat preorder.', v_item.name
          using errcode = '22023';
      end if;
    end if;

    if v_item.bundle_kind = 'withdraw' then
      if not exists (
        select 1
        from public.item_bundle_contents bc
        where bc.bundle_item_id = v_item.id
      ) then
        raise exception 'Paket "%" belum memiliki isi.', v_item.name
          using errcode = '22023';
      end if;

      for v_component in
        select bc.component_item_id, bc.quantity
        from public.item_bundle_contents bc
        where bc.bundle_item_id = v_item.id
      loop
        -- Kunci komponen agar perhitungan stok konsisten.
        perform 1
        from public.items
        where id = v_component.component_item_id
        for update;

        v_key := v_component.component_item_id::text;
        v_qty := coalesce((v_need ->> v_key)::integer, 0)
          + v_component.quantity * v_row.quantity;
        v_need := jsonb_set(v_need, array[v_key], to_jsonb(v_qty));
      end loop;
    elsif not v_row.preorder then
      if not v_item.is_sellable then
        raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
          v_item.name
          using errcode = '22023';
      end if;

      v_key := v_row.item_id::text;
      v_qty := coalesce((v_need ->> v_key)::integer, 0) + v_row.quantity;
      v_need := jsonb_set(v_need, array[v_key], to_jsonb(v_qty));
    end if;
  end loop;

  -- Tahap 2: pastikan stok tiap barang cukup untuk seluruh kebutuhan.
  -- Hanya berisi baris non-preorder; preorder sengaja dilewati.
  for v_key, v_qty in
    select key, value::integer from jsonb_each_text(v_need)
  loop
    select i.name into v_name from public.items i where i.id = v_key::uuid;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_key::uuid;

    v_reserved := public.reserved_stock_of(v_key::uuid)
      + public.crafting_reserved_stock_of(v_key::uuid);
    v_available := v_physical - v_reserved;

    if v_available < v_qty then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_name, greatest(v_available, 0), v_qty
        using errcode = '23514';
    end if;
  end loop;

  -- Tahap 3: susun baris order dan total.
  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      coalesce((entry ->> 'preorder')::boolean, false) as preorder,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2, 3
    order by 1, 2, 3
  loop
    select
      i.id, i.name, i.unit, i.pack_contents,
      i.sell_price, i.sell_price_kotor,
      i.currency, i.bundle_kind
    into v_item
    from public.items i
    where i.id = v_row.item_id;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_pack_size := public.item_pack_size(v_item.pack_contents);
    v_subtotal := round(v_price * v_row.quantity / v_pack_size, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'pack_size', v_pack_size,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal,
      'preorder', v_row.preorder,
      'bundle_item_id',
        case when v_item.bundle_kind = 'withdraw' then v_item.id::text else null end
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path,
    payment_status, is_preorder
  )
  values (
    v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof,
    v_payment, v_has_preorder
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal, bundle_item_id, is_preorder
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric,
    nullif(line ->> 'bundle_item_id', '')::uuid,
    coalesce((line ->> 'preorder')::boolean, false)
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'payment_status', v_payment::text,
      'preorder', v_has_preorder,
      'items', v_lines
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text)
  from public, anon;
grant execute on function public.create_order(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 4. decide_order — ACC preorder memeriksa stok lebih dulu
-- ------------------------------------------------------------
create or replace function public.decide_order(
  p_order_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_before jsonb;
  v_after jsonb;
  v_item record;
  v_component record;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_physical integer;
  v_reserved integer;
  v_available integer;
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau order yang dapat memproses order.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.status <> 'menunggu' then
    raise exception 'Order ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_order.user_id = v_actor then
    raise exception 'Tidak dapat memproses order sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_order);

  if p_approve then
    -- Preorder tidak mencadangkan stok, jadi ketersediaannya diperiksa di
    -- sini. Bila belum cukup, ACC dibatalkan agar stok tidak menjadi negatif.
    for v_item in
      select item_id, item_name, quantity, bundle_item_id, is_preorder
      from public.order_items
      where order_id = p_order_id
        and is_preorder
      order by item_id
    loop
      if v_item.bundle_item_id is null then
        select coalesce(sum(m.quantity), 0)::integer
        into v_physical
        from public.stock_movements m
        where m.item_id = v_item.item_id;

        v_reserved := public.reserved_stock_of(v_item.item_id)
          + public.crafting_reserved_stock_of(v_item.item_id);
        v_available := v_physical - v_reserved;

        if v_available < v_item.quantity then
          raise exception 'Stok "%" belum cukup untuk preorder: tersedia %, diminta %. Tambah stok dulu.',
            v_item.item_name, greatest(v_available, 0), v_item.quantity
            using errcode = '23514';
        end if;
      end if;
    end loop;

    update public.orders
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_order_id;

    -- Status sudah berubah, jadi reservasi order ini otomatis lepas.
    -- Stok fisik baru dikurangi di sini.
    for v_item in
      select item_id, item_name, quantity, bundle_item_id
      from public.order_items
      where order_id = p_order_id
      order by item_id
    loop
      if v_item.bundle_item_id is null then
        insert into public.stock_movements (
          item_id, movement_type, quantity, reference_id, actor_id, note
        )
        values (
          v_item.item_id,
          'order',
          -v_item.quantity,
          p_order_id,
          v_actor,
          'ACC order'
        );
      else
        -- Paket: kurangi stok tiap komponen.
        for v_component in
          select bc.component_item_id, bc.quantity
          from public.item_bundle_contents bc
          where bc.bundle_item_id = v_item.bundle_item_id
        loop
          insert into public.stock_movements (
            item_id, movement_type, quantity, reference_id, actor_id, note
          )
          values (
            v_component.component_item_id,
            'order',
            -(v_component.quantity * v_item.quantity),
            p_order_id,
            v_actor,
            'ACC ' || v_item.item_name
          );
        end loop;
      end if;
    end loop;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.orders
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_order_id;
  end if;

  select to_jsonb(o) into v_after from public.orders o where o.id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'order.approve' else 'order.reject' end,
    'orders',
    p_order_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_order(uuid, boolean, text) from public, anon;
grant execute on function public.decide_order(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------
-- 5. item_stock — baris preorder tidak mengurangi stok tersedia
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  public.item_pack_size(i.pack_contents) as pack_size,
  coalesce(m.total, 0)::integer as physical_pcs,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_pcs,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)::numeric
        / public.item_pack_size(i.pack_contents)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle,
  i.bundle_kind
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select item_id, sum(quantity) as total
  from (
    -- Order barang biasa; preorder tidak mencadangkan stok.
    select oi.item_id, oi.quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and not oi.is_preorder
      and oi.bundle_item_id is null
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select bc.component_item_id as item_id,
           oi.quantity * bc.quantity as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and not oi.is_preorder
  ) expanded
  group by item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- 6. preorder_overview — daftar PO yang bisa dilihat anggota
--    Hanya memuat kolom yang aman; tidak membuka order biasa.
-- ------------------------------------------------------------
drop view if exists public.preorder_overview;
create view public.preorder_overview
with (security_invoker = false) as
select
  o.id as order_id,
  o.user_id,
  p.ic_name,
  p.username,
  o.status,
  o.payment_status,
  o.total_bersih,
  o.total_kotor,
  o.note,
  o.created_at,
  o.decided_at,
  o.rejection_reason,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'item_name', oi.item_name,
        'quantity', oi.quantity,
        'unit', oi.unit::text
      )
      order by oi.item_name
    ) filter (where oi.id is not null),
    '[]'::jsonb
  ) as items,
  coalesce(sum(oi.quantity), 0)::integer as total_quantity
from public.orders o
join public.profiles p on p.id = o.user_id
left join public.order_items oi on oi.order_id = o.id
where o.is_preorder
  and public.is_active_member()
group by o.id, p.ic_name, p.username;

revoke all on public.preorder_overview from public, anon;
grant select on public.preorder_overview to authenticated, service_role;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004300_preorder.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004400_attachment_images.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Ikon Attachment (0044)
--
-- Keempat barang Attachment sebelumnya tidak punya ikon
-- (image_path kosong), sehingga antarmuka menampilkan ikon
-- kategori berupa kunci pas. Berkas gambarnya sudah tersedia
-- sejak lama di public/images/item-inventory, hanya belum
-- dirujuk oleh migrasi mana pun.
--
-- Pemetaan:
--   EXTENDED PISTOL     -> extended_pistol.webp  (magasin pistol)
--   EXTENDED SMG        -> extended_smg.webp     (magasin SMG)
--   SUPRESOR SMG        -> at_suppressor.webp    (peredam suara)
--   COMPENSATOR PYTHON  -> compensator.webp      (kompensator)
--
-- Menimpa path lama bila ada, karena ini memang penggantian
-- ikon. Idempoten: aman dijalankan berulang.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    ('EXTENDED PISTOL', 'extended_pistol.webp'),
    ('EXTENDED SMG', 'extended_smg.webp'),
    ('SUPRESOR SMG', 'at_suppressor.webp'),
    ('COMPENSATOR PYTHON', 'compensator.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name));

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004400_attachment_images.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004500_item_stock_business_reserved.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Perbaikan cadangan Bisnis pada item_stock (0045)
--
-- Migrasi 0043 (preorder) membuat ulang view public.item_stock
-- untuk mengecualikan baris preorder dari cadangan. Saat menulis
-- ulang, cabang cadangan Bisnis (barang keluar yang masih
-- menunggu) ikut hilang.
--
-- Akibatnya, transaksi Bisnis yang menunggu tidak lagi mengurangi
-- stok tersedia: `available_stock` kembali penuh padahal stok itu
-- sudah dijanjikan ke mitra. Angka ini dipakai pemilih barang,
-- validasi pesanan, dan pengajuan Bisnis berikutnya, sehingga
-- stok bisa dijanjikan dua kali.
--
-- Migrasi ini mengembalikan cabang tersebut sambil tetap
-- mempertahankan aturan preorder dari 0043:
--   - preorder    : tidak mencadangkan stok
--   - order biasa : mencadangkan stok (paket lewat komponennya)
--   - crafting    : mencadangkan bahan
--   - bisnis      : mencadangkan barang keluar yang menunggu
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  public.item_pack_size(i.pack_contents) as pack_size,
  coalesce(m.total, 0)::integer as physical_pcs,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_pcs,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)::numeric
        / public.item_pack_size(i.pack_contents)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle,
  i.bundle_kind
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select item_id, sum(quantity) as total
  from (
    -- Order barang biasa; preorder tidak mencadangkan stok.
    select oi.item_id, oi.quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and not oi.is_preorder
      and oi.bundle_item_id is null
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select bc.component_item_id as item_id,
           oi.quantity * bc.quantity as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and not oi.is_preorder
    union all
    -- Bisnis: barang keluar yang masih menunggu.
    select bi.item_id, bi.quantity
    from public.business_deal_items bi
    join public.business_deals bd on bd.id = bi.deal_id
    where bd.status = 'menunggu'
      and bi.direction = 'keluar'
  ) expanded
  group by item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004500_item_stock_business_reserved.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004600_order_income.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi — Pemasukan Withdraw Otomatis
-- 0046: saldo Uang Putih/Merah bertambah saat pembayaran selesai
--
-- Keputusan pengguna: withdraw baru menambah saldo brankas ketika
-- pembayarannya benar-benar selesai, bukan saat barang diserahkan.
--
--   * Order lunas saat diajukan → pemasukan dicatat saat ACC.
--   * Order hutang              → belum menambah saldo; pemasukan
--     dicatat ketika Waka menekan "Tandai lunas".
--   * Order ditolak/dibatalkan/menunggu tidak pernah menambah saldo.
--   * Withdraw lama tidak diisi ulang (mulai dari withdraw berikutnya).
--
-- Pemasukan dicatat per akun: `total_bersih` → Uang Putih,
-- `total_kotor` → Uang Merah. Satu order maksimal satu baris per
-- akun, dijaga indeks unik, sehingga ACC berulang atau klik
-- "Tandai lunas" dua kali tidak menggandakan saldo.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom penaut ke order
--    Tanpa FK (seperti created_by) agar riwayat keuangan tetap
--    utuh bila order dibersihkan.
-- ------------------------------------------------------------
alter table public.treasury_transactions
  add column if not exists order_id uuid;

comment on column public.treasury_transactions.order_id is
  'Order withdraw yang menjadi sumber pemasukan otomatis. NULL untuk transaksi manual.';

create unique index if not exists treasury_transactions_order_income_idx
  on public.treasury_transactions (order_id, account_id)
  where order_id is not null;

-- ------------------------------------------------------------
-- 2. Pencatat pemasukan withdraw
-- ------------------------------------------------------------
create or replace function public.record_order_income()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_putih uuid;
  v_merah uuid;
  v_name text;
  v_short text := upper(left(replace(new.id::text, '-', ''), 8));
  v_desc text;
begin
  -- Hanya order yang sudah disetujui dan sudah dibayar.
  if new.status not in ('disetujui', 'selesai')
     or new.payment_status <> 'lunas' then
    return new;
  end if;

  -- Abaikan perubahan yang tidak menyentuh status pembayaran.
  if tg_op = 'UPDATE'
     and old.status is not distinct from new.status
     and old.payment_status is not distinct from new.payment_status then
    return new;
  end if;

  select coalesce(
    nullif(btrim(p.ic_name), ''),
    nullif(btrim(p.username), ''),
    'Anggota'
  )
  into v_name
  from public.profiles p
  where p.id = new.user_id;

  v_desc := left(
    format('Withdraw #%s - %s', v_short, coalesce(v_name, 'Anggota')),
    300
  );

  -- Uang Putih
  if coalesce(new.total_bersih, 0) > 0 then
    select id into v_putih
    from public.treasury_accounts
    where code = 'putih';

    if v_putih is null then
      raise warning 'Akun Uang Putih tidak ada; pemasukan withdraw % dilewati.',
        v_short;
    else
      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at, order_id
      )
      values (
        v_putih, 'masuk', 'disetujui', new.total_bersih, v_desc, '#' || v_short,
        v_actor, v_actor, now(), new.id
      )
      on conflict (order_id, account_id) where order_id is not null do nothing;
    end if;
  end if;

  -- Uang Merah
  if coalesce(new.total_kotor, 0) > 0 then
    select id into v_merah
    from public.treasury_accounts
    where code = 'merah';

    if v_merah is null then
      raise warning 'Akun Uang Merah tidak ada; pemasukan withdraw % dilewati.',
        v_short;
    else
      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at, order_id
      )
      values (
        v_merah, 'masuk', 'disetujui', new.total_kotor,
        left(v_desc || ' (Uang Merah)', 300), '#' || v_short,
        v_actor, v_actor, now(), new.id
      )
      on conflict (order_id, account_id) where order_id is not null do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.record_order_income() from public, anon;

-- ------------------------------------------------------------
-- 3. Pasang trigger
--    Menempel pada tabel orders, bukan pada decide_order, agar
--    "Tandai lunas" (settle_order_payment) ikut tercatat tanpa
--    menduplikasi badan fungsi RPC.
-- ------------------------------------------------------------
drop trigger if exists orders_record_income on public.orders;
create trigger orders_record_income
after insert or update of status, payment_status on public.orders
for each row execute function public.record_order_income();

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004600_order_income.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004700_deposit_single_proof.sql >>>>>>>>>>
-- ============================================================
-- 0047 — Bukti gambar untuk lapor setoran satu barang
-- submit_deposit menerima p_proof_path opsional, sama seperti
-- submit_deposits. Bukti harus berada di folder milik pengunggah.
-- ============================================================

drop function if exists public.submit_deposit(uuid, integer, text, text);

create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null,
  p_payment_status text default 'hutang',
  p_proof_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period := 'mingguan';
  v_bounds record;
  v_value numeric(14, 2);
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah deposit harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 999999 then
    raise exception 'Jumlah deposit melebihi batas wajar.'
      using errcode = '22023';
  end if;

  -- Bukti harus berada di folder milik pengunggah.
  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id;

  if not found then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_item.is_sellable then
    raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if found then
    v_rule_id := v_rule.id;
    v_period := v_rule.period;
  else
    v_rule_id := null;
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_period, null);

  v_value := round(
    v_item.deposit_price * p_quantity
      / public.item_pack_size(v_item.pack_contents),
    2
  );

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note, proof_path, payment_status
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note, v_proof,
    v_payment
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_id,
    null,
    jsonb_build_object(
      'item', v_item.name,
      'quantity', p_quantity,
      'pack_size', public.item_pack_size(v_item.pack_contents),
      'value', v_value,
      'period', v_period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu',
      'payment_status', v_payment::text,
      'has_proof', v_proof is not null
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text, text, text)
  from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text, text, text)
  to authenticated;
-- <<<<<<<<<< 20261210004700_deposit_single_proof.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004800_crafting_proof.sql >>>>>>>>>>
-- ============================================================
-- 0048 - Bukti gambar untuk laporan crafting
-- submit_crafting menerima p_proof_path opsional. Bukti harus
-- berada di folder milik pengunggah, sama seperti deposit.
-- ============================================================

alter table public.crafting_requests
  add column if not exists proof_path text;

comment on column public.crafting_requests.proof_path is
  'Path gambar bukti hasil crafting di bucket privat bukti.';

drop function if exists public.submit_crafting(uuid, integer, text, integer);

create or replace function public.submit_crafting(
  p_recipe_id uuid,
  p_batches integer,
  p_note text default null,
  p_actual_output integer default null,
  p_proof_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_recipe public.crafting_recipes;
  v_output public.items;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_required integer;
  v_output_quantity integer;
  v_actual integer;
  v_request_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim laporan crafting.'
      using errcode = '42501';
  end if;

  if p_batches is null or p_batches <= 0 or p_batches > 999 then
    raise exception 'Jumlah percobaan craft harus antara 1 dan 999.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  -- Bukti harus berada di folder milik pengunggah.
  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  if v_proof is not null and char_length(v_proof) > 300 then
    raise exception 'Bukti tidak valid.'
      using errcode = '22023';
  end if;

  select * into v_recipe
  from public.crafting_recipes
  where id = p_recipe_id
  for update;

  if not found then
    raise exception 'Resep crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if not v_recipe.is_active then
    raise exception 'Resep "%" sedang tidak aktif.', v_recipe.name
      using errcode = '22023';
  end if;

  -- Perkiraan hasil bila semua percobaan berhasil.
  v_output_quantity := v_recipe.output_quantity * p_batches;

  if v_output_quantity > 999999 then
    raise exception 'Perkiraan hasil crafting melebihi batas wajar.'
      using errcode = '22023';
  end if;

  -- Hasil nyata wajib diisi. Bila tidak dikirim, pakai perkiraan agar
  -- klien lama tetap berfungsi.
  v_actual := coalesce(p_actual_output, v_output_quantity);

  if v_actual < 0 then
    raise exception 'Hasil jadi tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if v_actual > 999999 then
    raise exception 'Hasil jadi melebihi batas wajar.'
      using errcode = '22023';
  end if;

  if v_actual = 0 and v_note is null then
    raise exception 'Bila semua percobaan gagal, isi catatan agar peninjau tahu penyebabnya.'
      using errcode = '22023';
  end if;

  select * into v_output
  from public.items
  where id = v_recipe.output_item_id;

  if not found then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  for v_row in
    select cri.item_id, cri.quantity
    from public.crafting_recipe_ingredients cri
    where cri.recipe_id = p_recipe_id
    order by cri.item_id
  loop
    -- Kunci baris bahan agar dua laporan serentak diproses berurutan.
    select i.id, i.name into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_required := v_row.quantity * p_batches;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_required then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
        v_item.name, greatest(v_available, 0), v_required
        using errcode = '23514';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_required
    );
  end loop;

  insert into public.crafting_requests (
    user_id, recipe_id, recipe_name,
    output_item_id, output_item_name, output_unit, output_quantity,
    actual_output_quantity, batches, status, note, proof_path
  )
  values (
    v_actor, v_recipe.id, v_recipe.name,
    v_recipe.output_item_id, v_output.name, v_output.unit, v_output_quantity,
    v_actual, p_batches, 'menunggu', v_note, v_proof
  )
  returning id into v_request_id;

  insert into public.crafting_request_items (
    request_id, item_id, item_name, unit, quantity
  )
  select
    v_request_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    i.unit,
    (line ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) as line
  join public.items i on i.id = (line ->> 'item_id')::uuid;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'crafting.submit',
    'crafting_requests',
    v_request_id,
    null,
    jsonb_build_object(
      'recipe_id', v_recipe.id,
      'recipe_name', v_recipe.name,
      'batches', p_batches,
      'output_item', v_output.name,
      'expected_output', v_output_quantity,
      'actual_output', v_actual,
      'status', 'menunggu',
      'ingredients', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_crafting(uuid, integer, text, integer, text)
  from public, anon;
grant execute on function public.submit_crafting(uuid, integer, text, integer, text)
  to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004800_crafting_proof.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210004900_crafting_ingredient_order.sql >>>>>>>>>>
-- ============================================================
-- 0049 - Urutan bahan resep crafting
-- crafting_recipe_ingredients.order_index menyimpan posisi bahan
-- sesuai urutan yang dipilih pengelola (drag ke atas/bawah).
-- save_crafting_recipe menyimpan posisi dari indeks array JSON.
-- ============================================================

alter table public.crafting_recipe_ingredients
  add column if not exists order_index integer not null default 0;

comment on column public.crafting_recipe_ingredients.order_index is
  'Posisi bahan di daftar resep (mulai 0). Diatur lewat drag di dialog resep.';

create or replace function public.save_crafting_recipe(
  p_id uuid,
  p_name text,
  p_description text,
  p_output_item_id uuid,
  p_output_quantity integer,
  p_ingredients jsonb,
  p_is_active boolean default true,
  p_sort_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_output_name text;
  v_before jsonb;
  v_after jsonb;
  v_recipe_id uuid;
  v_row record;
  v_lines jsonb := '[]'::jsonb;
  v_count integer;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah resep crafting.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Nama resep harus 2 sampai 100 karakter.'
      using errcode = '22023';
  end if;

  if p_output_item_id is null then
    raise exception 'Barang hasil crafting wajib dipilih.'
      using errcode = '22023';
  end if;

  select i.name into v_output_name
  from public.items i
  where i.id = p_output_item_id;

  if v_output_name is null then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_output_quantity is null or p_output_quantity <= 0
     or p_output_quantity > 999999 then
    raise exception 'Hasil per craft harus antara 1 dan 999999.'
      using errcode = '22023';
  end if;

  if p_ingredients is null
     or jsonb_typeof(p_ingredients) <> 'array'
     or jsonb_array_length(p_ingredients) = 0 then
    raise exception 'Resep harus memiliki minimal satu bahan.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_ingredients) > 30 then
    raise exception 'Satu resep maksimal memuat 30 jenis bahan.'
      using errcode = '22023';
  end if;

  -- Bahan harus unik dan bukan barang hasil itu sendiri.
  if exists (
    select 1
    from jsonb_array_elements(p_ingredients) as entry
    group by (entry ->> 'item_id')
    having count(*) > 1
  ) then
    raise exception 'Bahan yang sama tidak boleh dipilih dua kali.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (t.entry ->> 'item_id')::uuid as item_id,
      (t.entry ->> 'quantity')::integer as quantity,
      (t.ord - 1)::integer as position
    from jsonb_array_elements(p_ingredients) with ordinality as t(entry, ord)
  loop
    if v_row.item_id is null then
      raise exception 'Bahan resep tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0
       or v_row.quantity > 999999 then
      raise exception 'Jumlah bahan harus antara 1 dan 999999.'
        using errcode = '22023';
    end if;

    if v_row.item_id = p_output_item_id then
      raise exception 'Barang hasil tidak boleh menjadi bahan resepnya sendiri.'
        using errcode = '22023';
    end if;

    select count(*) into v_count
    from public.items i
    where i.id = v_row.item_id;

    if v_count = 0 then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'quantity', v_row.quantity,
      'order_index', v_row.position
    );
  end loop;

  if p_id is null then
    insert into public.crafting_recipes (
      name, description, output_item_id, output_quantity,
      is_active, sort_order, created_by, updated_by
    )
    values (
      v_name, v_description, p_output_item_id, p_output_quantity,
      coalesce(p_is_active, true), coalesce(p_sort_order, 0),
      v_actor, v_actor
    )
    returning id into v_recipe_id;

    insert into public.crafting_recipe_ingredients (
      recipe_id, item_id, quantity, order_index
    )
    select
      v_recipe_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer,
      (line ->> 'order_index')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = v_recipe_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.create', 'crafting_recipes', v_recipe_id,
      null,
      v_after || jsonb_build_object('ingredients', v_lines)
    );
  else
    select to_jsonb(r) into v_before
    from public.crafting_recipes r
    where r.id = p_id
    for update;

    if v_before is null then
      raise exception 'Resep crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.crafting_recipes
    set name = v_name,
        description = v_description,
        output_item_id = p_output_item_id,
        output_quantity = p_output_quantity,
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        updated_by = v_actor
    where id = p_id;

    delete from public.crafting_recipe_ingredients
    where recipe_id = p_id;

    insert into public.crafting_recipe_ingredients (
      recipe_id, item_id, quantity, order_index
    )
    select
      p_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer,
      (line ->> 'order_index')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.update', 'crafting_recipes', p_id,
      v_before,
      v_after || jsonb_build_object('ingredients', v_lines)
    );

    v_recipe_id := p_id;
  end if;

  return v_recipe_id;
exception
  when unique_violation then
    raise exception 'Nama resep sudah digunakan.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) from public, anon;
grant execute on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210004900_crafting_ingredient_order.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210005000_earnings_exclude_rejected.sql >>>>>>>>>>
-- ============================================================
-- 0050 - Setoran ditolak tidak dihitung sebagai "sudah dibayar"
--
-- Sebelumnya earnings_overview.paid_amount menjumlahkan semua
-- setoran yang berstatus lunas atau sudah ber-payroll tanpa
-- melihat status verifikasinya. Akibatnya setoran yang dikirim
-- sebagai "lunas" lalu ditolak peninjau tetap ikut terhitung di
-- kartu "Sudah dibayar" (mis. 3 x $KK600.000 terbaca
-- $KK1.800.000 padahal satu ditolak dan seharusnya $KK1.200.000).
--
-- Aturan baru: setoran berstatus 'ditolak' tidak pernah masuk
-- paid_amount. Setoran lunas yang masih menunggu verifikasi tetap
-- dihitung sudah dibayar (uangnya sudah diterima tunai saat serah
-- terima), lalu hilang dari hitungan bila ditolak.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

drop view if exists public.earnings_overview;

create view public.earnings_overview
with (security_invoker = false) as
select
  p.id as user_id,
  p.ic_name,
  p.username,
  coalesce(sum(
    case
      when d.status = 'diverifikasi'
        and d.payroll_id is null
        and d.payment_status = 'hutang' then d.value
      else 0
    end
  ), 0)::numeric(14, 2) as unpaid_amount,
  count(*) filter (
    where d.status = 'diverifikasi'
      and d.payroll_id is null
      and d.payment_status = 'hutang'
  )::integer as unpaid_count,
  coalesce(sum(
    case
      when d.status <> 'ditolak'
        and (d.payroll_id is not null or d.payment_status = 'lunas') then d.value
      else 0
    end
  ), 0)::numeric(14, 2) as paid_amount,
  count(*) filter (where d.status = 'menunggu')::integer as pending_count
from public.profiles p
left join public.deposits d on d.user_id = p.id
where p.status = 'active'
  and (
    public.has_permission('payroll.pay')
    or p.id = (select auth.uid())
  )
group by p.id, p.ic_name, p.username;

revoke all on public.earnings_overview from public, anon;
grant select on public.earnings_overview to authenticated, service_role;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210005000_earnings_exclude_rejected.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210005100_deposit_payment_treasury.sql >>>>>>>>>>
-- ============================================================
-- 0051 - Pembayaran setoran otomatis mengurangi saldo brankas
--
-- Keputusan pengguna: saat setoran sudah diverifikasi dan
-- ditandai lunas, uang di brankas harus berkurang otomatis.
-- Sebelumnya pengurangan hanya dicatat manual lewat menu
-- transaksi keuangan.
--
-- Aturan
--   * Setoran berstatus 'diverifikasi' yang sudah dibayar
--     (payment_status = 'lunas' atau punya payroll_id) dicatat
--     sebagai satu transaksi `keluar` berstatus `disetujui`
--     sebesar deposits.value.
--   * Akun mengikuti mata uang barang: barang `kotor` (Barang
--     Haram) dibayar dari Uang Merah, barang `bersih` dari
--     Uang Putih. Sama seperti pemetaan harga jual di order.
--   * Setoran yang masih `menunggu` atau `ditolak` tidak pernah
--     mengurangi saldo. Setoran lunas yang ditolak tidak dicatat.
--   * Semua jalur pelunasan ikut tercatat karena trigger menempel
--     di tabel deposits: verifikasi setoran lunas, "Tandai lunas"
--     (settle_deposit_payment), dan Payroll (pay_payroll).
--   * Satu setoran maksimal satu baris transaksi, dijaga indeks
--     unik, sehingga verifikasi/pelunasan berulang tidak
--     menggandakan pengeluaran.
--   * Saldo tidak dicek di sini: verifikasi setoran tidak boleh
--     gagal hanya karena brankas sedang kosong. Bila saldo kurang,
--     buku besar menampilkan saldo negatif sebagai penanda.
--   * Setoran lama yang sudah diverifikasi dan lunas tidak diisi
--     ulang (mulai dari pelunasan berikutnya), agar tidak dobel
--     dengan pengeluaran manual yang mungkin sudah dicatat.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom penaut ke setoran
--    Tanpa FK (seperti order_id) agar riwayat keuangan tetap
--    utuh bila data setoran dibersihkan.
-- ------------------------------------------------------------
alter table public.treasury_transactions
  add column if not exists deposit_id uuid;

comment on column public.treasury_transactions.deposit_id is
  'Setoran yang dibayar lewat transaksi otomatis ini. NULL untuk transaksi manual.';

create unique index if not exists treasury_transactions_deposit_payment_idx
  on public.treasury_transactions (deposit_id)
  where deposit_id is not null;

-- ------------------------------------------------------------
-- 2. Pencatat pengeluaran pembayaran setoran
-- ------------------------------------------------------------
create or replace function public.record_deposit_payment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_short text := upper(left(replace(new.id::text, '-', ''), 8));
  v_name text;
  v_item text;
  v_currency text;
  v_account_code text;
  v_account_id uuid;
  v_desc text;
begin
  -- Hanya setoran terverifikasi yang sudah dibayar.
  if new.status <> 'diverifikasi' then
    return new;
  end if;

  if new.payment_status <> 'lunas' and new.payroll_id is null then
    return new;
  end if;

  if coalesce(new.value, 0) <= 0 then
    return new;
  end if;

  -- Abaikan perubahan yang tidak menyentuh status verifikasi atau
  -- status pembayaran.
  if tg_op = 'UPDATE'
     and old.status is not distinct from new.status
     and old.payment_status is not distinct from new.payment_status
     and old.payroll_id is not distinct from new.payroll_id then
    return new;
  end if;

  select coalesce(
    nullif(btrim(p.ic_name), ''),
    nullif(btrim(p.username), ''),
    'Anggota'
  )
  into v_name
  from public.profiles p
  where p.id = new.user_id;

  select i.name, i.currency::text
  into v_item, v_currency
  from public.items i
  where i.id = new.item_id;

  -- Barang kotor (Barang Haram) dibayar dari Uang Merah; sisanya
  -- dari Uang Putih.
  v_account_code := case when v_currency = 'kotor' then 'merah' else 'putih' end;

  select a.id into v_account_id
  from public.treasury_accounts a
  where a.code::text = v_account_code;

  if v_account_id is null then
    raise warning 'Akun brankas % tidak ada; pembayaran setoran % dilewati.',
      v_account_code, v_short;
    return new;
  end if;

  v_desc := format(
    'Deposit #%s - %s (%s)',
    v_short,
    coalesce(v_name, 'Anggota'),
    coalesce(v_item, 'Barang')
  );

  if v_account_code = 'merah' then
    v_desc := v_desc || ' (Uang Merah)';
  end if;

  insert into public.treasury_transactions (
    account_id, type, status, amount, description, reference,
    created_by, decided_by, decided_at, deposit_id
  )
  values (
    v_account_id, 'keluar', 'disetujui', new.value, left(v_desc, 300),
    '#' || v_short, v_actor, v_actor, now(), new.id
  )
  on conflict (deposit_id) where deposit_id is not null do nothing;

  return new;
end;
$$;

revoke all on function public.record_deposit_payment() from public, anon;

-- ------------------------------------------------------------
-- 3. Pasang trigger
--    Menempel di tabel deposits agar semua jalur pelunasan
--    (verifikasi, Tandai lunas, Payroll) ikut tercatat.
-- ------------------------------------------------------------
drop trigger if exists deposits_record_payment on public.deposits;
create trigger deposits_record_payment
after insert or update of status, payment_status, payroll_id on public.deposits
for each row execute function public.record_deposit_payment();

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210005100_deposit_payment_treasury.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210005200_announcement_popup.sql >>>>>>>>>>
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
-- <<<<<<<<<< 20261210005200_announcement_popup.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210005300_profile_notifications.sql >>>>>>>>>>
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
-- <<<<<<<<<< 20261210005300_profile_notifications.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210005400_lock_profile_identity.sql >>>>>>>>>>
-- ============================================================
-- 0054 - Nama IC & username tidak dapat diubah sendiri
--
-- Keputusan pengguna: halaman Profil Saya hanya untuk mengganti
-- kata sandi. Nama IC dan username harus tetap agar anggota mudah
-- dikenali; hanya Oyabun (untuk akun lain) atau admin yang boleh
-- mengubahnya.
--
-- Perubahan
--   1. Hapus RPC update_my_profile.
--   2. Perketat trigger protect_profile_privileges: perubahan
--      ic_name dan username ikut dijaga seperti status, jabatan,
--      dan kolom persetujuan. UPDATE langsung oleh anggota sendiri
--      ditolak.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

drop function if exists public.update_my_profile(text, text);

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

  if new.ic_name is distinct from old.ic_name
     or new.username is distinct from old.username
     or new.status is distinct from old.status
     or new.rank_id is distinct from old.rank_id
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.rejection_reason is distinct from old.rejection_reason then

    v_is_self := auth.uid() is not null and old.id = auth.uid();

    -- User (termasuk Oyabun) tidak boleh mengubah kolom terjaga akunnya
    -- sendiri lewat UPDATE langsung. Perubahan oleh Oyabun untuk akun lain
    -- tetap diizinkan, dan proses SQL administratif tetap berjalan.
    v_allowed :=
      (public.is_oyabun() and not v_is_self)
      or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (
        auth.uid() is null
        and session_user in ('postgres', 'supabase_admin')
      );

    if not v_allowed then
      raise exception 'Nama IC, username, status, jabatan, dan kolom persetujuan hanya dapat diubah oleh Oyabun.'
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

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210005400_lock_profile_identity.sql <<<<<<<<<<

-- >>>>>>>>>> 20261210005500_payroll_debt_offset.sql >>>>>>>>>>
-- ============================================================
-- Jigokubara-Gumi - Potong Hutang Otomatis di Payroll (0055)
--
-- Saat Waka/Oyabun membayar pendapatan anggota, hutang withdraw
-- anggota tersebut dipotong otomatis dari pendapatan dengan
-- mata uang yang sama (Uang Putih memotong hutang putih, Uang
-- Merah memotong hutang merah).
--
-- Aturan
--   * Hutang yang dipotong adalah order berstatus disetujui/selesai
--     dengan payment_status = 'hutang' dan masih punya sisa.
--   * Urutan pelunasan: order terlama lebih dulu.
--   * Bisa sebagian: pendapatan yang tidak cukup memotong seluruh
--     order hanya mengurangi sebagian hutang order tersebut.
--   * payment_status tetap 'hutang' sampai sisa putih dan merah
--     keduanya nol, lalu menjadi 'lunas'.
--   * Pendapatan tetap dicatat penuh (total_amount = nilai bruto);
--     potongan disimpan terpisah di payrolls.
--   * Brankas tetap mencatat pengeluaran bruto (trigger 0051) dan
--     pemasukan pelunasan hutang (trigger di bawah), sehingga
--     dampak bersihnya sama dengan uang tunai yang benar-benar
--     dibayarkan (bruto - potongan).
--   * Order yang sudah lunas tidak dapat dikembalikan menjadi hutang.
--   * Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Pembayaran sebagian order
-- ------------------------------------------------------------
alter table public.orders
  add column if not exists paid_bersih numeric(14, 2) not null default 0,
  add column if not exists paid_kotor numeric(14, 2) not null default 0;

comment on column public.orders.paid_bersih is
  'Bagian total_bersih yang sudah dilunasi (penuh, offset payroll, atau manual).';
comment on column public.orders.paid_kotor is
  'Bagian total_kotor yang sudah dilunasi (penuh, offset payroll, atau manual).';

alter table public.orders
  drop constraint if exists orders_paid_valid;
alter table public.orders
  add constraint orders_paid_valid check (
    paid_bersih >= 0
    and paid_kotor >= 0
    and paid_bersih <= total_bersih
    and paid_kotor <= total_kotor
  );

-- Order lama yang sudah lunas dan disetujui/selesai dianggap sudah
-- dibayar penuh. Order lunas yang masih menunggu tetap 0 sampai ACC.
update public.orders
set paid_bersih = total_bersih,
    paid_kotor = total_kotor
where payment_status = 'lunas'
  and status in ('disetujui', 'selesai')
  and (paid_bersih <> total_bersih or paid_kotor <> total_kotor);

-- ------------------------------------------------------------
-- 2. Kolom potongan hutang pada payroll
-- ------------------------------------------------------------
alter table public.payrolls
  add column if not exists debt_offset_putih numeric(14, 2) not null default 0,
  add column if not exists debt_offset_kotor numeric(14, 2) not null default 0,
  add column if not exists debt_orders jsonb not null default '[]'::jsonb;

comment on column public.payrolls.debt_offset_putih is
  'Potongan hutang withdraw Uang Putih dari pendapatan payroll ini.';
comment on column public.payrolls.debt_offset_kotor is
  'Potongan hutang withdraw Uang Merah dari pendapatan payroll ini.';
comment on column public.payrolls.debt_orders is
  'Rincian order yang dipotong: [{order_id, putih, kotor}].';

alter table public.payrolls
  drop constraint if exists payrolls_debt_offset_valid;
alter table public.payrolls
  add constraint payrolls_debt_offset_valid check (
    debt_offset_putih >= 0
    and debt_offset_kotor >= 0
    and debt_offset_putih + debt_offset_kotor <= total_amount
  );
alter table public.payrolls
  drop constraint if exists payrolls_debt_orders_array;
alter table public.payrolls
  add constraint payrolls_debt_orders_array check (
    jsonb_typeof(debt_orders) = 'array'
  );

-- ------------------------------------------------------------
-- 3. Sinkronisasi status pembayaran order (sebelum update)
-- ------------------------------------------------------------
create or replace function public.orders_prepare_payment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.payment_status = 'lunas' and new.payment_status <> 'lunas' then
    raise exception 'Pembayaran order yang sudah lunas tidak dapat diubah menjadi hutang.'
      using errcode = '42501';
  end if;

  new.paid_bersih := coalesce(new.paid_bersih, 0);
  new.paid_kotor := coalesce(new.paid_kotor, 0);

  -- Pelunasan penuh lewat jalur manual atau offset terakhir.
  if new.payment_status = 'lunas' and old.payment_status = 'hutang' then
    new.paid_bersih := new.total_bersih;
    new.paid_kotor := new.total_kotor;
  end if;

  -- Order yang lunas sejak diajukan baru diakui penuh saat ACC.
  if new.payment_status = 'lunas'
     and old.payment_status = 'lunas'
     and new.status in ('disetujui', 'selesai')
     and old.status not in ('disetujui', 'selesai') then
    new.paid_bersih := new.total_bersih;
    new.paid_kotor := new.total_kotor;
  end if;

  -- Offset sebagian yang sudah menutup seluruh sisa menjadi lunas.
  if new.payment_status = 'hutang'
     and (new.total_bersih + new.total_kotor) > 0
     and new.paid_bersih >= new.total_bersih
     and new.paid_kotor >= new.total_kotor then
    new.payment_status := 'lunas';
  end if;

  if new.paid_bersih < old.paid_bersih
     or new.paid_kotor < old.paid_kotor then
    raise exception 'Pembayaran order tidak dapat dikurangi.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.orders_prepare_payment() from public, anon;

drop trigger if exists orders_prepare_payment on public.orders;
create trigger orders_prepare_payment
before update on public.orders
for each row execute function public.orders_prepare_payment();

-- ------------------------------------------------------------
-- 4. Pemasukan withdraw bertahap (mengikuti selisih paid)
-- ------------------------------------------------------------
-- Satu order kini bisa punya beberapa baris pemasukan (potongan
-- sebagian). Indeks unik lama diganti indeks biasa.
drop index if exists public.treasury_transactions_order_income_idx;
create index if not exists treasury_transactions_order_idx
  on public.treasury_transactions (order_id)
  where order_id is not null;

create or replace function public.record_order_income()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_putih uuid;
  v_merah uuid;
  v_name text;
  v_short text := upper(left(replace(new.id::text, '-', ''), 8));
  v_desc text;
  v_delta_putih numeric(14, 2) := 0;
  v_delta_kotor numeric(14, 2) := 0;
begin
  if new.status not in ('disetujui', 'selesai') then
    return new;
  end if;

  if tg_op <> 'UPDATE' then
    return new;
  end if;

  v_delta_putih := greatest(
    coalesce(new.paid_bersih, 0) - coalesce(old.paid_bersih, 0),
    0
  );
  v_delta_kotor := greatest(
    coalesce(new.paid_kotor, 0) - coalesce(old.paid_kotor, 0),
    0
  );

  if v_delta_putih <= 0 and v_delta_kotor <= 0 then
    return new;
  end if;

  select coalesce(
    nullif(btrim(p.ic_name), ''),
    nullif(btrim(p.username), ''),
    'Anggota'
  )
  into v_name
  from public.profiles p
  where p.id = new.user_id;

  v_desc := left(
    format('Withdraw #%s - %s', v_short, coalesce(v_name, 'Anggota')),
    300
  );

  -- Uang Putih
  if v_delta_putih > 0 then
    select id into v_putih
    from public.treasury_accounts
    where code = 'putih';

    if v_putih is null then
      raise warning 'Akun Uang Putih tidak ada; pemasukan withdraw % dilewati.',
        v_short;
    else
      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at, order_id
      )
      values (
        v_putih, 'masuk', 'disetujui', v_delta_putih, v_desc, '#' || v_short,
        v_actor, v_actor, now(), new.id
      );
    end if;
  end if;

  -- Uang Merah
  if v_delta_kotor > 0 then
    select id into v_merah
    from public.treasury_accounts
    where code = 'merah';

    if v_merah is null then
      raise warning 'Akun Uang Merah tidak ada; pemasukan withdraw % dilewati.',
        v_short;
    else
      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at, order_id
      )
      values (
        v_merah, 'masuk', 'disetujui', v_delta_kotor,
        left(v_desc || ' (Uang Merah)', 300), '#' || v_short,
        v_actor, v_actor, now(), new.id
      );
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.record_order_income() from public, anon;

drop trigger if exists orders_record_income on public.orders;
create trigger orders_record_income
after update of status, payment_status, paid_bersih, paid_kotor on public.orders
for each row execute function public.record_order_income();

-- ------------------------------------------------------------
-- 5. Tandai lunas manual tetap melunasi sisa
-- ------------------------------------------------------------
create or replace function public.settle_order_payment(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau order yang dapat menandai pembayaran.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_order.status not in ('disetujui', 'selesai') then
    raise exception 'Pembayaran hanya dapat ditandai lunas setelah order disetujui.'
      using errcode = '22023';
  end if;

  if v_order.payment_status = 'lunas' then
    return;
  end if;

  update public.orders
  set payment_status = 'lunas'
  where id = p_order_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.payment.settled',
    'orders',
    p_order_id,
    jsonb_build_object(
      'payment_status', v_order.payment_status::text,
      'paid_bersih', v_order.paid_bersih,
      'paid_kotor', v_order.paid_kotor
    ),
    jsonb_build_object(
      'payment_status', 'lunas',
      'paid_bersih', v_order.total_bersih,
      'paid_kotor', v_order.total_kotor
    )
  );
end;
$$;

revoke all on function public.settle_order_payment(uuid) from public, anon;
grant execute on function public.settle_order_payment(uuid) to authenticated;

-- ------------------------------------------------------------
-- 6. Rekap pendapatan: pisah mata uang + sisa hutang
-- ------------------------------------------------------------
drop view if exists public.earnings_overview;

create view public.earnings_overview
with (security_invoker = false) as
select
  p.id as user_id,
  p.ic_name,
  p.username,
  coalesce(d.unpaid_amount, 0)::numeric(14, 2) as unpaid_amount,
  coalesce(d.unpaid_putih, 0)::numeric(14, 2) as unpaid_putih,
  coalesce(d.unpaid_kotor, 0)::numeric(14, 2) as unpaid_kotor,
  coalesce(d.unpaid_count, 0)::integer as unpaid_count,
  coalesce(d.paid_amount, 0)::numeric(14, 2) as paid_amount,
  coalesce(d.pending_count, 0)::integer as pending_count,
  coalesce(o.debt_putih, 0)::numeric(14, 2) as debt_putih,
  coalesce(o.debt_kotor, 0)::numeric(14, 2) as debt_kotor,
  coalesce(o.debt_count, 0)::integer as debt_count
from public.profiles p
left join (
  select
    d.user_id,
    coalesce(sum(
      case
        when d.status = 'diverifikasi'
          and d.payroll_id is null
          and d.payment_status = 'hutang' then d.value
        else 0
      end
    ), 0)::numeric(14, 2) as unpaid_amount,
    coalesce(sum(
      case
        when d.status = 'diverifikasi'
          and d.payroll_id is null
          and d.payment_status = 'hutang'
          and i.currency is distinct from 'kotor' then d.value
        else 0
      end
    ), 0)::numeric(14, 2) as unpaid_putih,
    coalesce(sum(
      case
        when d.status = 'diverifikasi'
          and d.payroll_id is null
          and d.payment_status = 'hutang'
          and i.currency = 'kotor' then d.value
        else 0
      end
    ), 0)::numeric(14, 2) as unpaid_kotor,
    count(*) filter (
      where d.status = 'diverifikasi'
        and d.payroll_id is null
        and d.payment_status = 'hutang'
    )::integer as unpaid_count,
    coalesce(sum(
      case
        when d.status <> 'ditolak'
          and (d.payroll_id is not null or d.payment_status = 'lunas') then d.value
        else 0
      end
    ), 0)::numeric(14, 2) as paid_amount,
    count(*) filter (where d.status = 'menunggu')::integer as pending_count
  from public.deposits d
  left join public.items i on i.id = d.item_id
  group by d.user_id
) d on d.user_id = p.id
left join (
  select
    o.user_id,
    coalesce(sum(greatest(o.total_bersih - o.paid_bersih, 0)), 0)::numeric(14, 2)
      as debt_putih,
    coalesce(sum(greatest(o.total_kotor - o.paid_kotor, 0)), 0)::numeric(14, 2)
      as debt_kotor,
    count(*)::integer as debt_count
  from public.orders o
  where o.status in ('disetujui', 'selesai')
    and o.payment_status = 'hutang'
    and (o.total_bersih > o.paid_bersih or o.total_kotor > o.paid_kotor)
  group by o.user_id
) o on o.user_id = p.id
where p.status = 'active'
  and (
    public.has_permission('payroll.pay')
    or p.id = (select auth.uid())
  );

revoke all on public.earnings_overview from public, anon;
grant select on public.earnings_overview to authenticated, service_role;

-- ------------------------------------------------------------
-- 7. pay_payroll - bayar pendapatan + potong hutang otomatis
-- ------------------------------------------------------------
-- Signature lama (3 argumen) diganti agar tidak ambigu.
drop function if exists public.pay_payroll(uuid, text, uuid[]);

create or replace function public.pay_payroll(
  p_user_id uuid,
  p_note text default null,
  p_deposit_ids uuid[] default null,
  p_offset_debt boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_total numeric(14, 2);
  v_count integer;
  v_payroll_id uuid;
  v_ids uuid[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_earn_putih numeric(14, 2) := 0;
  v_earn_kotor numeric(14, 2) := 0;
  v_avail_putih numeric(14, 2) := 0;
  v_avail_kotor numeric(14, 2) := 0;
  v_offset_putih numeric(14, 2) := 0;
  v_offset_kotor numeric(14, 2) := 0;
  v_pay_putih numeric(14, 2);
  v_pay_kotor numeric(14, 2);
  v_debt_orders jsonb := '[]'::jsonb;
  v_order record;
begin
  if v_actor is null or not public.has_permission('payroll.pay') then
    raise exception 'Kamu tidak memiliki izin membayar pendapatan.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat membayar pendapatan sendiri.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = p_user_id and p.status = 'active'
  ) then
    raise exception 'Anggota tidak ditemukan atau belum aktif.'
      using errcode = 'P0002';
  end if;

  -- Kunci baris setoran yang akan dibayar, lalu hitung totalnya.
  select array_agg(d.id)
  into v_ids
  from (
    select d.id
    from public.deposits d
    where d.user_id = p_user_id
      and d.status = 'diverifikasi'
      and d.payroll_id is null
      and d.payment_status = 'hutang'
      and (p_deposit_ids is null or d.id = any (p_deposit_ids))
    for update
  ) d;

  if v_ids is null then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  select
    coalesce(sum(d.value), 0)::numeric(14, 2),
    count(*)::integer,
    coalesce(sum(
      case when i.currency = 'kotor' then d.value else 0 end
    ), 0)::numeric(14, 2),
    coalesce(sum(
      case when i.currency = 'kotor' then 0 else d.value end
    ), 0)::numeric(14, 2)
  into v_total, v_count, v_earn_kotor, v_earn_putih
  from public.deposits d
  join public.items i on i.id = d.item_id
  where d.id = any (v_ids);

  if v_count = 0 then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  if v_total <= 0 then
    raise exception 'Total pendapatan nol; periksa harga setor barang.'
      using errcode = '22023';
  end if;

  -- Potong hutang withdraw dengan mata uang yang sama, order terlama dulu.
  if coalesce(p_offset_debt, true) then
    v_avail_putih := v_earn_putih;
    v_avail_kotor := v_earn_kotor;

    for v_order in
      select o.id, o.total_bersih, o.total_kotor, o.paid_bersih, o.paid_kotor
      from public.orders o
      where o.user_id = p_user_id
        and o.status in ('disetujui', 'selesai')
        and o.payment_status = 'hutang'
        and (o.total_bersih > o.paid_bersih or o.total_kotor > o.paid_kotor)
      order by o.created_at asc, o.id asc
      for update
    loop
      exit when v_avail_putih <= 0 and v_avail_kotor <= 0;

      v_pay_putih := least(
        greatest(v_order.total_bersih - v_order.paid_bersih, 0),
        v_avail_putih
      );
      v_pay_kotor := least(
        greatest(v_order.total_kotor - v_order.paid_kotor, 0),
        v_avail_kotor
      );

      if v_pay_putih > 0 or v_pay_kotor > 0 then
        update public.orders
        set paid_bersih = paid_bersih + v_pay_putih,
            paid_kotor = paid_kotor + v_pay_kotor,
            payment_status = case
              when paid_bersih + v_pay_putih >= total_bersih
               and paid_kotor + v_pay_kotor >= total_kotor
              then 'lunas'::public.order_payment_status
              else payment_status
            end
        where id = v_order.id;

        v_offset_putih := v_offset_putih + v_pay_putih;
        v_offset_kotor := v_offset_kotor + v_pay_kotor;
        v_avail_putih := v_avail_putih - v_pay_putih;
        v_avail_kotor := v_avail_kotor - v_pay_kotor;

        v_debt_orders := v_debt_orders || jsonb_build_object(
          'order_id', v_order.id,
          'putih', v_pay_putih,
          'kotor', v_pay_kotor
        );
      end if;
    end loop;
  end if;

  insert into public.payrolls (
    user_id, total_amount, deposit_count, paid_by, note,
    debt_offset_putih, debt_offset_kotor, debt_orders
  )
  values (
    p_user_id, v_total, v_count, v_actor, v_note,
    v_offset_putih, v_offset_kotor, v_debt_orders
  )
  returning id into v_payroll_id;

  update public.deposits
  set payroll_id = v_payroll_id,
      payment_status = 'lunas'
  where id = any (v_ids);

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'payroll.pay',
    'payrolls',
    v_payroll_id,
    null,
    jsonb_build_object(
      'user_id', p_user_id,
      'total_amount', v_total,
      'deposit_count', v_count,
      'deposit_ids', v_ids,
      'note', v_note,
      'debt_offset_putih', v_offset_putih,
      'debt_offset_kotor', v_offset_kotor,
      'debt_orders', v_debt_orders,
      'net_amount', v_total - v_offset_putih - v_offset_kotor
    )
  );

  return v_payroll_id;
end;
$$;

revoke all on function public.pay_payroll(uuid, text, uuid[], boolean)
  from public, anon;
grant execute on function public.pay_payroll(uuid, text, uuid[], boolean)
  to authenticated;

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210005500_payroll_debt_offset.sql <<<<<<<<<<
