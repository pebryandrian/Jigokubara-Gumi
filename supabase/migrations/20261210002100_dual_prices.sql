-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Dua harga jual)
-- 0021: harga Uang Putih dan Uang Merah untuk barang withdraw
--
-- Sebelumnya satu barang hanya punya satu harga jual dengan penanda
-- `currency`. Barang Prepare kini dapat dijual dengan salah satu dari
-- dua mata uang dengan harga berbeda, sehingga harga dipisah:
--   * sell_price       = harga Uang Putih (bersih)
--   * sell_price_kotor = harga Uang Merah (kotor)
-- `currency` tetap ada sebagai mata uang bawaan untuk tampilan.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

alter table public.items
  add column if not exists sell_price_kotor numeric(14, 2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'items_sell_price_kotor_non_negative'
  ) then
    alter table public.items
      add constraint items_sell_price_kotor_non_negative
      check (sell_price_kotor is null or sell_price_kotor >= 0);
  end if;
end
$$;

-- ------------------------------------------------------------
-- Harga Uang Merah lama dipindah ke kolom baru.
-- Sebelum migrasi ini, barang ber-currency 'kotor' menyimpan harga
-- Uang Merah di `sell_price`. Setelah dipindah, `sell_price`
-- dikosongkan agar tidak terbaca sebagai harga Uang Putih.
-- ------------------------------------------------------------
update public.items
set sell_price_kotor = sell_price,
    sell_price = null
where currency = 'kotor'
  and sell_price is not null
  and sell_price_kotor is null;

-- ------------------------------------------------------------
-- View stok: tambah sell_price_kotor dan pakai untuk nilai stok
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
  coalesce(r.total, 0)::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0))::integer as available_stock,
  case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end as pack_size,
  (coalesce(m.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as physical_pcs,
  (coalesce(r.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as reserved_pcs,
  ((coalesce(m.total, 0) - coalesce(r.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) <= 0 then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- create_order — mata uang per baris
-- Setiap baris boleh memilih 'bersih' (Uang Putih) atau 'kotor'
-- (Uang Merah). Bila tidak dipilih, dipakai harga yang tersedia.
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null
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
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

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
    user_id, status, total_bersih, total_kotor, note, proof_path
  )
  values (v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof)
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
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text) from public, anon;
grant execute on function public.create_order(jsonb, text, text) to authenticated;

-- ------------------------------------------------------------
-- save_item — tambah p_sell_price_kotor
-- ------------------------------------------------------------
drop function if exists public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
);

create or replace function public.save_item(
  p_id uuid,
  p_category_id uuid,
  p_name text,
  p_subcategory text,
  p_unit public.item_unit,
  p_pack_contents text,
  p_sell_price numeric,
  p_sell_price_kotor numeric,
  p_deposit_price numeric,
  p_currency public.currency_kind,
  p_min_stock integer,
  p_description text,
  p_requires_deposit boolean,
  p_is_active boolean,
  p_sort_order integer,
  p_is_sellable boolean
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

  if p_sell_price_kotor is not null and p_sell_price_kotor < 0 then
    raise exception 'Harga Uang Merah tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_deposit_price is not null and p_deposit_price < 0 then
    raise exception 'Harga deposit tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_min_stock is not null and p_min_stock < 0 then
    raise exception 'Ambang stok minimum tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.items (
      category_id, name, subcategory, unit, pack_contents,
      sell_price, sell_price_kotor, deposit_price, currency, min_stock,
      description, requires_deposit, is_active, sort_order, is_sellable
    )
    values (
      p_category_id,
      v_name,
      nullif(btrim(coalesce(p_subcategory, '')), ''),
      coalesce(p_unit, 'pcs'),
      nullif(btrim(coalesce(p_pack_contents, '')), ''),
      p_sell_price,
      p_sell_price_kotor,
      p_deposit_price,
      coalesce(p_currency, 'bersih'),
      coalesce(p_min_stock, 0),
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_requires_deposit, false),
      coalesce(p_is_active, true),
      coalesce(p_sort_order, 0),
      coalesce(p_is_sellable, true)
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
        sell_price_kotor = p_sell_price_kotor,
        deposit_price = p_deposit_price,
        currency = coalesce(p_currency, currency),
        min_stock = coalesce(p_min_stock, min_stock),
        description = nullif(btrim(coalesce(p_description, '')), ''),
        requires_deposit = coalesce(p_requires_deposit, requires_deposit),
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        is_sellable = coalesce(p_is_sellable, is_sellable)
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
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) from public, anon;
grant execute on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) to authenticated;

notify pgrst, 'reload schema';
