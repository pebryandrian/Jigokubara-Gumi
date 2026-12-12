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
