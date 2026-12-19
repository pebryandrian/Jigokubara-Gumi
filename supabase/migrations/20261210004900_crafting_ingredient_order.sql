-- ============================================================
-- 0049 - Urutan bahan resep crafting
-- crafting_recipe_ingredients.order_index menyimpan posisi bahan
-- sesuai urutan yang dipilih pengelola (drag ke atas/bawah).
-- save_crafting_recipe menyimpan posisi dari indeks array JSON.
-- ============================================================

alter table public.crafting_recipe_ingredients
  add column if not exists order_index integer not null default 0;

comment on column public.crafting_recipe_ingredients.order_index is
  'Posisi bahan di daftar resep (mulai 0). Diatur lewat drag di dialog resep.';

create or replace function public.save_crafting_recipe(
  p_id uuid,
  p_name text,
  p_description text,
  p_output_item_id uuid,
  p_output_quantity integer,
  p_ingredients jsonb,
  p_is_active boolean default true,
  p_sort_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_output_name text;
  v_before jsonb;
  v_after jsonb;
  v_recipe_id uuid;
  v_row record;
  v_lines jsonb := '[]'::jsonb;
  v_count integer;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah resep crafting.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Nama resep harus 2 sampai 100 karakter.'
      using errcode = '22023';
  end if;

  if p_output_item_id is null then
    raise exception 'Barang hasil crafting wajib dipilih.'
      using errcode = '22023';
  end if;

  select i.name into v_output_name
  from public.items i
  where i.id = p_output_item_id;

  if v_output_name is null then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_output_quantity is null or p_output_quantity <= 0
     or p_output_quantity > 999999 then
    raise exception 'Hasil per craft harus antara 1 dan 999999.'
      using errcode = '22023';
  end if;

  if p_ingredients is null
     or jsonb_typeof(p_ingredients) <> 'array'
     or jsonb_array_length(p_ingredients) = 0 then
    raise exception 'Resep harus memiliki minimal satu bahan.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_ingredients) > 30 then
    raise exception 'Satu resep maksimal memuat 30 jenis bahan.'
      using errcode = '22023';
  end if;

  -- Bahan harus unik dan bukan barang hasil itu sendiri.
  if exists (
    select 1
    from jsonb_array_elements(p_ingredients) as entry
    group by (entry ->> 'item_id')
    having count(*) > 1
  ) then
    raise exception 'Bahan yang sama tidak boleh dipilih dua kali.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (t.entry ->> 'item_id')::uuid as item_id,
      (t.entry ->> 'quantity')::integer as quantity,
      (t.ord - 1)::integer as position
    from jsonb_array_elements(p_ingredients) with ordinality as t(entry, ord)
  loop
    if v_row.item_id is null then
      raise exception 'Bahan resep tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0
       or v_row.quantity > 999999 then
      raise exception 'Jumlah bahan harus antara 1 dan 999999.'
        using errcode = '22023';
    end if;

    if v_row.item_id = p_output_item_id then
      raise exception 'Barang hasil tidak boleh menjadi bahan resepnya sendiri.'
        using errcode = '22023';
    end if;

    select count(*) into v_count
    from public.items i
    where i.id = v_row.item_id;

    if v_count = 0 then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'quantity', v_row.quantity,
      'order_index', v_row.position
    );
  end loop;

  if p_id is null then
    insert into public.crafting_recipes (
      name, description, output_item_id, output_quantity,
      is_active, sort_order, created_by, updated_by
    )
    values (
      v_name, v_description, p_output_item_id, p_output_quantity,
      coalesce(p_is_active, true), coalesce(p_sort_order, 0),
      v_actor, v_actor
    )
    returning id into v_recipe_id;

    insert into public.crafting_recipe_ingredients (
      recipe_id, item_id, quantity, order_index
    )
    select
      v_recipe_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer,
      (line ->> 'order_index')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = v_recipe_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.create', 'crafting_recipes', v_recipe_id,
      null,
      v_after || jsonb_build_object('ingredients', v_lines)
    );
  else
    select to_jsonb(r) into v_before
    from public.crafting_recipes r
    where r.id = p_id
    for update;

    if v_before is null then
      raise exception 'Resep crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.crafting_recipes
    set name = v_name,
        description = v_description,
        output_item_id = p_output_item_id,
        output_quantity = p_output_quantity,
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        updated_by = v_actor
    where id = p_id;

    delete from public.crafting_recipe_ingredients
    where recipe_id = p_id;

    insert into public.crafting_recipe_ingredients (
      recipe_id, item_id, quantity, order_index
    )
    select
      p_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer,
      (line ->> 'order_index')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.update', 'crafting_recipes', p_id,
      v_before,
      v_after || jsonb_build_object('ingredients', v_lines)
    );

    v_recipe_id := p_id;
  end if;

  return v_recipe_id;
exception
  when unique_violation then
    raise exception 'Nama resep sudah digunakan.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) from public, anon;
grant execute on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) to authenticated;

notify pgrst, 'reload schema';
