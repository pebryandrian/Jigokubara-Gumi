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
