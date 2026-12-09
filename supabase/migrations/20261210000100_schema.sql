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