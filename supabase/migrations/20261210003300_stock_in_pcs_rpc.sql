-- ============================================================
-- Jigokubara-Gumi — RPC Mengikuti Stok Pcs
-- 0033: menyesuaikan perhitungan uang pada RPC agar jumlah
-- barang dibaca sebagai pcs, sementara harga tetap per satuan
-- (paket/pcs/clip).
--
-- Nilai  = harga_per_satuan × jumlah_pcs / pack_size
-- Batas jumlah dinaikkan karena pcs jauh lebih besar dari paket
-- (mis. 100 paket = 10.000 pcs).
-- ============================================================

-- ------------------------------------------------------------
-- 1. create_order — subtotal proporsional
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

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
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
      'subtotal', v_subtotal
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
-- 2. submit_deposit — nilai proporsional
-- ------------------------------------------------------------
drop function if exists public.submit_deposit(uuid, integer, text);

create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null,
  p_payment_status text default 'hutang'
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
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim deposit.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Jumlah deposit harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_quantity > 999999 then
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

  v_value := round(
    v_item.deposit_price * p_quantity
      / public.item_pack_size(v_item.pack_contents),
    2
  );

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note, payment_status
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note,
    v_payment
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
      'pack_size', public.item_pack_size(v_item.pack_contents),
      'value', v_value,
      'period', v_period::text,
      'period_start', v_bounds.period_start,
      'status', 'menunggu',
      'payment_status', v_payment::text
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text, text)
  from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 3. submit_deposits — nilai proporsional per baris
-- ------------------------------------------------------------
drop function if exists public.submit_deposits(jsonb, text, text);

create or replace function public.submit_deposits(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'hutang'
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
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'hutang');
  v_payment public.order_payment_status;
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

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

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

    if v_row.quantity > 999999 then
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

    v_value := round(
      v_item.deposit_price * v_row.quantity
        / public.item_pack_size(v_item.pack_contents),
      2
    );

    insert into public.deposits (
      user_id, item_id, rule_id, quantity, unit_price, value,
      status, period_start, period_end, note, batch_id, proof_path,
      payment_status
    )
    values (
      v_actor, v_row.item_id, v_rule_id, v_row.quantity,
      v_item.deposit_price, v_value, 'menunggu',
      v_bounds.period_start, v_bounds.period_end,
      v_note, v_batch, v_proof, v_payment
    );

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_row.quantity,
      'pack_size', public.item_pack_size(v_item.pack_contents),
      'value', v_value,
      'payment_status', v_payment::text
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
      'payment_status', v_payment,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_batch;
end;
$$;

revoke all on function public.submit_deposits(jsonb, text, text, text)
  from public, anon;
grant execute on function public.submit_deposits(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 4. verify_deposit — paket setoran dipecah sesuai pcs
-- ------------------------------------------------------------
create or replace function public.verify_deposit(
  p_deposit_id uuid,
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
  v_deposit public.deposits;
  v_item_name text;
  v_pack_size integer;
  v_has_bundle boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.review') then
    raise exception 'Kamu tidak memiliki izin memverifikasi setoran.'
      using errcode = '42501';
  end if;

  select * into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'Setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deposit.status <> 'menunggu' then
    raise exception 'Setoran ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deposit.user_id = v_actor then
    raise exception 'Tidak dapat memverifikasi setoran sendiri.'
      using errcode = '42501';
  end if;

  select i.name, public.item_pack_size(i.pack_contents)
  into v_item_name, v_pack_size
  from public.items i
  where i.id = v_deposit.item_id;

  v_before := to_jsonb(v_deposit);

  if p_approve then
    update public.deposits
    set status = 'diverifikasi',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = null
    where id = p_deposit_id;

    select exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id
    ) into v_has_bundle;

    if v_has_bundle then
      -- Paket setoran: stok masuk sebagai komponen.
      -- Jumlah setoran dalam pcs diubah dulu menjadi jumlah paket.
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      select
        bc.component_item_id,
        'setoran',
        round(
          bc.quantity * v_deposit.quantity
            / greatest(v_pack_size, 1)::numeric
        )::integer,
        p_deposit_id,
        v_actor,
        'Setoran ' || coalesce(v_item_name, 'paket')
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id;
    else
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_deposit.item_id,
        'setoran',
        v_deposit.quantity,
        p_deposit_id,
        v_actor,
        'Setoran diverifikasi'
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.deposits
    set status = 'ditolak',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deposit_id;
  end if;

  select to_jsonb(d) into v_after
  from public.deposits d
  where d.id = p_deposit_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'deposit.verify' else 'deposit.reject' end,
    'deposits',
    p_deposit_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.verify_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.verify_deposit(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
