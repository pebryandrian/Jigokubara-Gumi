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
