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
