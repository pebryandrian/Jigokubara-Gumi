-- ============================================================
-- Jigokubara-Gumi — Fase 2 (Brankas)
-- 0007: RPC atomik katalog dan pergerakan stok
-- Setiap aksi menulis activity_logs dalam transaksi yang sama.
-- ============================================================

-- ------------------------------------------------------------
-- save_category — buat atau ubah kategori
-- ------------------------------------------------------------
create or replace function public.save_category(
  p_id uuid,
  p_name text,
  p_description text,
  p_sort_order integer,
  p_is_active boolean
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
    raise exception 'Hanya pengelola katalog yang dapat mengubah kategori.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Nama kategori harus 2 sampai 60 karakter.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.categories (name, description, sort_order, is_active)
    values (
      v_name,
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_sort_order, 0),
      coalesce(p_is_active, true)
    )
    returning id into v_id;

    select to_jsonb(c) into v_after from public.categories c where c.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'category.create', 'categories', v_id, null, v_after);
  else
    select to_jsonb(c) into v_before
    from public.categories c
    where c.id = p_id
    for update;

    if v_before is null then
      raise exception 'Kategori tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.categories
    set name = v_name,
        description = nullif(btrim(coalesce(p_description, '')), ''),
        sort_order = coalesce(p_sort_order, sort_order),
        is_active = coalesce(p_is_active, is_active)
    where id = p_id;

    select to_jsonb(c) into v_after from public.categories c where c.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'category.update', 'categories', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Nama kategori sudah digunakan.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_category(uuid, text, text, integer, boolean)
  from public, anon;
grant execute on function public.save_category(uuid, text, text, integer, boolean)
  to authenticated;

-- ------------------------------------------------------------
-- save_item — buat atau ubah barang
-- ------------------------------------------------------------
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
  p_sort_order integer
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
      description, requires_deposit, is_active, sort_order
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
      coalesce(p_sort_order, 0)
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
        sort_order = coalesce(p_sort_order, sort_order)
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
  public.currency_kind, integer, text, boolean, boolean, integer
) from public, anon;
grant execute on function public.save_item(
  uuid, uuid, text, text, public.item_unit, text, numeric, numeric,
  public.currency_kind, integer, text, boolean, boolean, integer
) to authenticated;

-- ------------------------------------------------------------
-- record_stock_movement — restock / order / setoran / koreksi
-- ------------------------------------------------------------
create or replace function public.record_stock_movement(
  p_item_id uuid,
  p_type public.stock_movement_type,
  p_quantity integer,
  p_note text,
  p_reference_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := btrim(coalesce(p_note, ''));
  v_before integer;
  v_after integer;
  v_id uuid;
  v_item_name text;
begin
  if v_actor is null or not public.has_permission('inventory.manage') then
    raise exception 'Hanya pengelola inventaris yang dapat mencatat pergerakan stok.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity = 0 then
    raise exception 'Jumlah pergerakan stok tidak boleh nol.'
      using errcode = '22023';
  end if;

  if p_type = 'koreksi' and char_length(v_note) < 5 then
    raise exception 'Koreksi stok wajib menyertakan alasan minimal 5 karakter.'
      using errcode = '22023';
  end if;

  -- Kunci baris barang agar perhitungan stok sebelum/sesudah konsisten.
  select i.name into v_item_name
  from public.items i
  where i.id = p_item_id
  for update;

  if v_item_name is null then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  select coalesce(sum(m.quantity), 0)::integer
  into v_before
  from public.stock_movements m
  where m.item_id = p_item_id;

  insert into public.stock_movements (
    item_id, movement_type, quantity, reference_id, actor_id, note
  )
  values (
    p_item_id,
    p_type,
    p_quantity,
    p_reference_id,
    v_actor,
    nullif(v_note, '')
  )
  returning id into v_id;

  v_after := v_before + p_quantity;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'stock.' || p_type::text,
    'stock_movements',
    v_id,
    jsonb_build_object(
      'item_id', p_item_id,
      'item_name', v_item_name,
      'physical_stock', v_before
    ),
    jsonb_build_object(
      'item_id', p_item_id,
      'item_name', v_item_name,
      'physical_stock', v_after,
      'quantity', p_quantity,
      'note', nullif(v_note, '')
    )
  );

  return v_id;
end;
$$;

revoke all on function public.record_stock_movement(
  uuid, public.stock_movement_type, integer, text, uuid
) from public, anon;
grant execute on function public.record_stock_movement(
  uuid, public.stock_movement_type, integer, text, uuid
) to authenticated;

notify pgrst, 'reload schema';
