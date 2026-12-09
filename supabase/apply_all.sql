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
-- Kategori awal
-- ------------------------------------------------------------
insert into public.categories (name, description, sort_order)
values
  ('Disnaker', 'Barang hasil kerja legal yang diperdagangkan brankas.', 1),
  ('Barang Haram', 'Barang terlarang dan perlengkapan operasi.', 2),
  ('Hasil Jewelry', 'Barang bernilai tinggi hasil rampasan.', 3)
on conflict do nothing;

-- ------------------------------------------------------------
-- Katalog awal sesuai PRD v2 bagian 5.7 (54 item)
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

    -- Barang Haram (30)
    ('Barang Haram', 'Bibit jamur', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 1),
    ('Barang Haram', 'Jamur Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 2),
    ('Barang Haram', 'Paketan Jamur', 'Narkotika & Olahan', 'paket', null, null, null, 'bersih', 3),
    ('Barang Haram', 'Bibit Singkong', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 4),
    ('Barang Haram', 'Singkong Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 5),
    ('Barang Haram', 'Paketan Singkong', 'Narkotika & Olahan', 'paket', null, null, null, 'bersih', 6),
    ('Barang Haram', 'Bibit Borax', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 7),
    ('Barang Haram', 'Borax Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 8),
    ('Barang Haram', 'Paketan Borax', 'Narkotika & Olahan', 'paket', null, null, null, 'bersih', 9),
    ('Barang Haram', 'Kulit Jadi', 'Bahan Olahan', 'pcs', null, null, null, 'bersih', 10),
    ('Barang Haram', 'Kulit Singa Mentah', 'Bahan Olahan', 'pcs', null, null, null, 'bersih', 11),
    ('Barang Haram', 'PYTHON', 'Senjata', 'pcs', null, null, null, 'bersih', 12),
    ('Barang Haram', 'SMG MK2', 'Senjata', 'pcs', null, null, null, 'bersih', 13),
    ('Barang Haram', 'COMBAT', 'Senjata', 'pcs', null, null, null, 'bersih', 14),
    ('Barang Haram', 'Medium Armor', 'Armor', 'pcs', null, null, null, 'bersih', 15),
    ('Barang Haram', 'Small Armor', 'Armor', 'pcs', null, null, null, 'bersih', 16),
    ('Barang Haram', 'Light Armor', 'Armor', 'pcs', null, null, null, 'bersih', 17),
    ('Barang Haram', 'Peluru .50 BMG', 'Amunisi', 'pcs', null, null, null, 'bersih', 18),
    ('Barang Haram', 'Peluru 7.62x39', 'Amunisi', 'pcs', null, null, null, 'bersih', 19),
    ('Barang Haram', 'Peluru .44 Magnum', 'Amunisi', 'pcs', null, null, null, 'bersih', 20),
    ('Barang Haram', 'Peluru 9mm', 'Amunisi', 'pcs', null, null, null, 'bersih', 21),
    ('Barang Haram', 'Peluru .22 Long Rifle', 'Amunisi', 'pcs', null, null, null, 'bersih', 22),
    ('Barang Haram', 'Thermite', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 23),
    ('Barang Haram', 'USB Virus', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 24),
    ('Barang Haram', 'Alat Peretas', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 25),
    ('Barang Haram', 'Lockpick', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 26),
    ('Barang Haram', 'EXTENDED PISTOL', 'Attachment Senjata', 'pcs', null, 80000, null, 'kotor', 27),
    ('Barang Haram', 'EXTENDED SMG', 'Attachment Senjata', 'pcs', null, 80000, null, 'kotor', 28),
    ('Barang Haram', 'SUPRESOR SMG', 'Attachment Senjata', 'pcs', null, 70000, null, 'kotor', 29),
    ('Barang Haram', 'COMPENSATOR PYTHON', 'Attachment Senjata', 'pcs', null, 120000, null, 'kotor', 30),

    -- Hasil Jewelry (1)
    ('Hasil Jewelry', 'Rolex', null, 'pcs', null, null, null, 'bersih', 1)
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
  select 1
  from public.items i
  where i.category_id = c.id
    and lower(btrim(i.name)) = lower(btrim(d.name))
);

notify pgrst, 'reload schema';
-- <<<<<<<<<< 20261210000800_inventory_seed.sql <<<<<<<<<<
