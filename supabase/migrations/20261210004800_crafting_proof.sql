-- ============================================================
-- 0048 - Bukti gambar untuk laporan crafting
-- submit_crafting menerima p_proof_path opsional. Bukti harus
-- berada di folder milik pengunggah, sama seperti deposit.
-- ============================================================

alter table public.crafting_requests
  add column if not exists proof_path text;

comment on column public.crafting_requests.proof_path is
  'Path gambar bukti hasil crafting di bucket privat bukti.';

drop function if exists public.submit_crafting(uuid, integer, text, integer);

create or replace function public.submit_crafting(
  p_recipe_id uuid,
  p_batches integer,
  p_note text default null,
  p_actual_output integer default null,
  p_proof_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_recipe public.crafting_recipes;
  v_output public.items;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_required integer;
  v_output_quantity integer;
  v_actual integer;
  v_request_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim laporan crafting.'
      using errcode = '42501';
  end if;

  if p_batches is null or p_batches <= 0 or p_batches > 999 then
    raise exception 'Jumlah percobaan craft harus antara 1 dan 999.'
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

  if v_proof is not null and char_length(v_proof) > 300 then
    raise exception 'Bukti tidak valid.'
      using errcode = '22023';
  end if;

  select * into v_recipe
  from public.crafting_recipes
  where id = p_recipe_id
  for update;

  if not found then
    raise exception 'Resep crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if not v_recipe.is_active then
    raise exception 'Resep "%" sedang tidak aktif.', v_recipe.name
      using errcode = '22023';
  end if;

  -- Perkiraan hasil bila semua percobaan berhasil.
  v_output_quantity := v_recipe.output_quantity * p_batches;

  if v_output_quantity > 999999 then
    raise exception 'Perkiraan hasil crafting melebihi batas wajar.'
      using errcode = '22023';
  end if;

  -- Hasil nyata wajib diisi. Bila tidak dikirim, pakai perkiraan agar
  -- klien lama tetap berfungsi.
  v_actual := coalesce(p_actual_output, v_output_quantity);

  if v_actual < 0 then
    raise exception 'Hasil jadi tidak boleh negatif.'
      using errcode = '22023';
  end if;

  if v_actual > 999999 then
    raise exception 'Hasil jadi melebihi batas wajar.'
      using errcode = '22023';
  end if;

  if v_actual = 0 and v_note is null then
    raise exception 'Bila semua percobaan gagal, isi catatan agar peninjau tahu penyebabnya.'
      using errcode = '22023';
  end if;

  select * into v_output
  from public.items
  where id = v_recipe.output_item_id;

  if not found then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  for v_row in
    select cri.item_id, cri.quantity
    from public.crafting_recipe_ingredients cri
    where cri.recipe_id = p_recipe_id
    order by cri.item_id
  loop
    -- Kunci baris bahan agar dua laporan serentak diproses berurutan.
    select i.id, i.name into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_required := v_row.quantity * p_batches;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_required then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
        v_item.name, greatest(v_available, 0), v_required
        using errcode = '23514';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_required
    );
  end loop;

  insert into public.crafting_requests (
    user_id, recipe_id, recipe_name,
    output_item_id, output_item_name, output_unit, output_quantity,
    actual_output_quantity, batches, status, note, proof_path
  )
  values (
    v_actor, v_recipe.id, v_recipe.name,
    v_recipe.output_item_id, v_output.name, v_output.unit, v_output_quantity,
    v_actual, p_batches, 'menunggu', v_note, v_proof
  )
  returning id into v_request_id;

  insert into public.crafting_request_items (
    request_id, item_id, item_name, unit, quantity
  )
  select
    v_request_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    i.unit,
    (line ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) as line
  join public.items i on i.id = (line ->> 'item_id')::uuid;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'crafting.submit',
    'crafting_requests',
    v_request_id,
    null,
    jsonb_build_object(
      'recipe_id', v_recipe.id,
      'recipe_name', v_recipe.name,
      'batches', p_batches,
      'output_item', v_output.name,
      'expected_output', v_output_quantity,
      'actual_output', v_actual,
      'status', 'menunggu',
      'ingredients', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_crafting(uuid, integer, text, integer, text)
  from public, anon;
grant execute on function public.submit_crafting(uuid, integer, text, integer, text)
  to authenticated;

notify pgrst, 'reload schema';
