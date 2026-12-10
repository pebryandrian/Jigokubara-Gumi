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
