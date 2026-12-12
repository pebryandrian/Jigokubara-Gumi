-- ============================================================
-- Jigokubara-Gumi — Laporan Hasil Crafting
-- 0036: pengajuan dilakukan SETELAH crafting di dalam game.
--
-- Alasan
--   Resep hanya template bahan. Hasil crafting di dalam game
--   tidak menentu: bisa gagal, dan bahan tetap terpakai. Karena
--   itu jumlah hasil tidak boleh dihitung otomatis dari resep,
--   melainkan dilaporkan anggota setelah crafting selesai.
--
-- Alur baru
--   1. Anggota crafting di dalam game (bahan sudah terpakai,
--      hasil sebagian atau seluruhnya gagal).
--   2. Anggota mengirim laporan: resep, jumlah percobaan craft,
--      dan HASIL NYATA yang diperoleh (boleh 0).
--   3. Selama menunggu, bahan tetap dicadangkan agar stok yang
--      sudah terpakai di game tidak bisa diambil orang lain.
--   4. Waka/Oyabun memverifikasi. Bahan dipotong dan hasil nyata
--      masuk stok dalam satu transaksi.
--
-- Kolom baru
--   crafting_requests.actual_output_quantity
--     Jumlah hasil nyata. NULL hanya untuk baris lama; laporan
--     baru selalu mengisinya. Nilai 0 berarti semua gagal.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom hasil nyata
-- ------------------------------------------------------------
alter table public.crafting_requests
  add column if not exists actual_output_quantity integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'crafting_requests_actual_output_check'
      and conrelid = 'public.crafting_requests'::regclass
  ) then
    alter table public.crafting_requests
      add constraint crafting_requests_actual_output_check
      check (actual_output_quantity is null or actual_output_quantity >= 0);
  end if;
end
$$;

comment on column public.crafting_requests.actual_output_quantity is
  'Hasil nyata hasil crafting di dalam game. 0 berarti semua percobaan gagal.';

-- ------------------------------------------------------------
-- 2. submit_crafting — menerima hasil nyata
--
-- Tanda tangan lama (3 argumen) dihapus agar tidak ada dua
-- versi fungsi dengan nama sama.
-- ------------------------------------------------------------
drop function if exists public.submit_crafting(uuid, integer, text);

create or replace function public.submit_crafting(
  p_recipe_id uuid,
  p_batches integer,
  p_note text default null,
  p_actual_output integer default null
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
    actual_output_quantity, batches, status, note
  )
  values (
    v_actor, v_recipe.id, v_recipe.name,
    v_recipe.output_item_id, v_output.name, v_output.unit, v_output_quantity,
    v_actual, p_batches, 'menunggu', v_note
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
      'note', v_note
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_crafting(uuid, integer, text, integer)
  from public, anon;
grant execute on function public.submit_crafting(uuid, integer, text, integer)
  to authenticated;

-- ------------------------------------------------------------
-- 3. decide_crafting — stok masuk sebesar hasil NYATA
--
-- Bahan tetap dipotong seluruhnya (bahan sudah terpakai di game
-- walau crafting gagal). Hasil 0 tidak membuat baris stok baru.
-- ------------------------------------------------------------
create or replace function public.decide_crafting(
  p_request_id uuid,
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
  v_request public.crafting_requests;
  v_item record;
  v_output public.items;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actual integer;
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau yang dapat memproses laporan crafting.'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.crafting_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Laporan crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_request.status <> 'menunggu' then
    raise exception 'Laporan crafting ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_request.user_id = v_actor then
    raise exception 'Tidak dapat memproses laporan crafting sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_request);

  if p_approve then
    -- Status berubah lebih dulu agar reservasi laporan ini lepas
    -- sebelum stok fisik dipotong.
    update public.crafting_requests
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_request_id;

    for v_item in
      select cri.item_id, cri.item_name, cri.quantity
      from public.crafting_request_items cri
      where cri.request_id = p_request_id
      order by cri.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_item.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_item.item_id;

      v_reserved := public.reserved_stock_of(v_item.item_id)
        + public.crafting_reserved_stock_of(v_item.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_item.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.item_name, greatest(v_available, 0), v_item.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_item.item_id,
        'crafting_withdraw',
        -v_item.quantity,
        p_request_id,
        v_actor,
        'Bahan crafting: ' || v_request.recipe_name
      );
    end loop;

    select * into v_output
    from public.items
    where id = v_request.output_item_id
    for update;

    if not found then
      raise exception 'Barang hasil crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    -- Hasil nyata; baris lama tanpa kolom ini memakai perkiraan.
    v_actual := coalesce(
      v_request.actual_output_quantity,
      v_request.output_quantity
    );

    if v_actual > 0 then
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_request.output_item_id,
        'crafting_deposit',
        v_actual,
        p_request_id,
        v_actor,
        case
          when v_actual = v_request.output_quantity
            then 'Hasil crafting: ' || v_request.recipe_name
          else 'Hasil crafting: ' || v_request.recipe_name
            || ' (' || v_actual || ' dari perkiraan '
            || v_request.output_quantity || ')'
        end
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.crafting_requests
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_request_id;
  end if;

  select to_jsonb(cr) into v_after
  from public.crafting_requests cr
  where cr.id = p_request_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'crafting.approve' else 'crafting.reject' end,
    'crafting_requests',
    p_request_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_crafting(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_crafting(uuid, boolean, text)
  to authenticated;

notify pgrst, 'reload schema';
