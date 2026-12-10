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
