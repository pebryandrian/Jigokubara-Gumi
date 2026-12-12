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
