-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Deposit/Withdraw)
-- 0016: mode jual/setor, tampilan stok pcs, dan penyesuaian RPC
--
-- Aturan bisnis:
--   * Disnaker & Barang Haram hanya untuk setoran. Barang ini tidak
--     dijual di kantor, sehingga sell_price dikosongkan dan tidak
--     dapat diambil lewat order (withdraw).
--   * Prepare, Attachment, dan Alat Rampok/Heist dapat diambil
--     (withdraw) dari brankas.
--   * Brankas menampilkan stok dalam pcs. Untuk barang yang
--     disetor per paket, jumlah pcs dihitung dari isi paket
--     (mis. "100 Pcs" berarti 1 paket = 100 pcs).
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Penanda barang yang dapat dijual/diambil
-- ------------------------------------------------------------
alter table public.items
  add column if not exists is_sellable boolean not null default true;

update public.items i
set is_sellable = false,
    sell_price = null
from public.categories c
where c.id = i.category_id
  and lower(btrim(c.name)) in ('disnaker', 'barang haram');

update public.items i
set is_sellable = true
from public.categories c
where c.id = i.category_id
  and lower(btrim(c.name)) in (
    'prepare', 'attachment', 'alat rampok/heist'
  );

-- ------------------------------------------------------------
-- 2. View stok: tambah is_sellable, isi paket, dan stok pcs
--    Isi paket dibaca dari pack_contents ("100 Pcs" -> 100).
--    Barang tanpa keterangan isi dianggap 1 pcs per satuan.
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
    when coalesce(i.sell_price, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0) * coalesce(i.sell_price, i.deposit_price),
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
-- 3. create_order — hanya barang yang dapat dijual/diambil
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
    select
      i.id, i.name, i.unit, i.sell_price, i.currency,
      i.is_active, i.is_sellable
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
      raise exception 'Barang "%" hanya untuk setoran dan tidak dapat diambil.',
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
-- 4. submit_deposit — hanya barang setoran, aturan opsional
--    Setoran tanpa aturan tetap dicatat dan menambah pendapatan,
--    tetapi tidak dihitung ke target periode.
-- ------------------------------------------------------------
create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null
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
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim setoran.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah setoran harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 9999 then
    raise exception 'Jumlah setoran melebihi batas wajar.'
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
    raise exception 'Barang "%" dijual di kantor dan tidak dapat disetor.',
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
    raise exception 'Harga setor "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_period, null);

  v_value := round(v_item.deposit_price * p_quantity, 2);

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note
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
      'status', 'menunggu'
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text) from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text) to authenticated;

-- ------------------------------------------------------------
-- 5. save_item — tambah penanda dapat dijual
--    Tanda tangan lama dihapus agar tidak ambigu.
-- ------------------------------------------------------------
drop function if exists public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer
);

create or replace function public.save_item(
  p_id uuid,
  p_category_id uuid,
  p_name text,
  p_subcategory text,
  p_unit public.item_unit,
  p_pack_contents text,
  p_sell_price numeric,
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

  if p_deposit_price is not null and p_deposit_price < 0 then
    raise exception 'Harga setor tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_min_stock is not null and p_min_stock < 0 then
    raise exception 'Ambang stok minimum tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.items (
      category_id, name, subcategory, unit, pack_contents,
      sell_price, deposit_price, currency, min_stock,
      description, requires_deposit, is_active, sort_order, is_sellable
    )
    values (
      p_category_id,
      v_name,
      nullif(btrim(coalesce(p_subcategory, '')), ''),
      coalesce(p_unit, 'pcs'),
      nullif(btrim(coalesce(p_pack_contents, '')), ''),
      p_sell_price,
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
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) from public, anon;
grant execute on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer, boolean
) to authenticated;

notify pgrst, 'reload schema';
