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
