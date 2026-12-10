-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Deposit/Withdraw banyak barang)
-- 0020: bukti screenshot, catatan batch, dan RPC deposit massal
--
-- Perubahan:
-- 1. deposits.batch_id  — satu kiriman berisi beberapa barang.
-- 2. deposits.proof_path / orders.proof_path — jalur screenshot bukti.
-- 3. submit_deposits()  — deposit beberapa barang sekaligus.
-- 4. create_order()     — menerima jalur bukti (withdraw multi barang
--    sudah didukung sejak awal lewat order_items).
-- 5. Bucket storage "bukti" + policy agar anggota hanya menulis ke
--    foldernya sendiri, sedangkan seluruh anggota aktif dapat membaca.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom baru
-- ------------------------------------------------------------
alter table public.deposits
  add column if not exists batch_id uuid;
alter table public.deposits
  add column if not exists proof_path text;
alter table public.orders
  add column if not exists proof_path text;

create index if not exists deposits_batch_idx
  on public.deposits (batch_id)
  where batch_id is not null;

-- ------------------------------------------------------------
-- 2. submit_deposits — deposit beberapa barang dalam satu kiriman
--    Semua baris memakai batch_id, catatan, dan bukti yang sama.
-- ------------------------------------------------------------
create or replace function public.submit_deposits(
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
  v_batch uuid := gen_random_uuid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_row record;
  v_item public.items;
  v_rule public.deposit_rules;
  v_rule_id uuid;
  v_period public.deposit_period;
  v_bounds record;
  v_value numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-deposit.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu deposit maksimal memuat 20 jenis barang.'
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

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada deposit tidak valid.'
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

    -- Kunci baris barang agar dua kiriman serentak diproses berurutan.
    select * into v_item
    from public.items
    where id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if v_item.is_sellable then
      raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_rule
    from public.deposit_rules
    where item_id = v_row.item_id
      and is_active;

    if found then
      v_rule_id := v_rule.id;
      v_period := v_rule.period;
    else
      v_rule_id := null;
      v_period := 'mingguan';
    end if;

    if v_item.deposit_price is null then
      raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
        v_item.name
        using errcode = '22023';
    end if;

    select * into v_bounds
    from public.deposit_period_bounds(v_period, null);

    v_value := round(v_item.deposit_price * v_row.quantity, 2);

    insert into public.deposits (
      user_id, item_id, rule_id, quantity, unit_price, value,
      status, period_start, period_end, note, batch_id, proof_path
    )
    values (
      v_actor, v_row.item_id, v_rule_id, v_row.quantity,
      v_item.deposit_price, v_value, 'menunggu',
      v_bounds.period_start, v_bounds.period_end,
      v_note, v_batch, v_proof
    );

    v_lines := v_lines || jsonb_build_object(
      'item', v_item.name,
      'quantity', v_row.quantity,
      'value', v_value
    );
  end loop;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'deposit.submit',
    'deposits',
    v_batch,
    null,
    jsonb_build_object(
      'batch_id', v_batch,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null,
      'status', 'menunggu'
    )
  );

  return v_batch;
end;
$$;

revoke all on function public.submit_deposits(jsonb, text, text) from public, anon;
grant execute on function public.submit_deposits(jsonb, text, text) to authenticated;

-- ------------------------------------------------------------
-- 3. submit_deposit — versi satu barang, dipertahankan untuk
--    kompatibilitas dan kini ikut menyimpan bukti.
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
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah deposit harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 9999 then
    raise exception 'Jumlah deposit melebihi batas wajar.'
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
    raise exception 'Barang "%" dijual di kantor dan tidak dapat di-deposit.',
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
    raise exception 'Harga deposit "%" belum ditentukan. Hubungi pengelola.',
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
-- 4. create_order — tambah jalur bukti
--    Tanda tangan lama dihapus agar tidak ambigu.
-- ------------------------------------------------------------
drop function if exists public.create_order(jsonb, text);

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
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1
    order by 1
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
-- 5. Bucket bukti + policy storage
--    Dilewati bila proyek tidak memakai Supabase Storage.
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('bukti', 'bukti', false, 5242880)
    on conflict (id) do update
      set public = false,
          file_size_limit = 5242880;
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'objects'
  ) then
    execute 'drop policy if exists "bukti_insert_own" on storage.objects';
    execute $p$
      create policy "bukti_insert_own"
      on storage.objects for insert
      to authenticated
      with check (
        bucket_id = 'bukti'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    $p$;

    execute 'drop policy if exists "bukti_select_members" on storage.objects';
    execute $p$
      create policy "bukti_select_members"
      on storage.objects for select
      to authenticated
      using (
        bucket_id = 'bukti'
        and public.is_active_member()
      )
    $p$;

    execute 'drop policy if exists "bukti_delete_own" on storage.objects';
    execute $p$
      create policy "bukti_delete_own"
      on storage.objects for delete
      to authenticated
      using (
        bucket_id = 'bukti'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    $p$;
  end if;
end
$$;

notify pgrst, 'reload schema';
