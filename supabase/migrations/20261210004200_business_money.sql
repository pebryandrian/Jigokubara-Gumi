-- ============================================================
-- Jigokubara-Gumi — Uang pada transaksi Bisnis (0042)
--
-- Sebelumnya Bisnis hanya mencatat barter barang. Kenyataannya
-- sebagian transaksi antar kelompok adalah jual-beli: kita
-- menyerahkan uang lalu menerima barang, atau sebaliknya.
--
-- Satu transaksi kini punya tiga kemungkinan:
--   barter        barang keluar  <-> barang masuk
--   pembelian     uang keluar    ->  barang masuk
--   penjualan     barang keluar  ->  uang masuk
-- Ketiganya boleh digabung (mis. barang + uang untuk menyeimbangkan).
--
-- Kolom baru pada business_deals:
--   money_direction  keluar = kita bayar, masuk = kita terima
--   money_currency   putih | merah (kode akun brankas uang)
--   money_amount     nominal, wajib > 0 bila diisi
--
-- Saat ACC, uang dicatat sebagai treasury_transactions berstatus
-- disetujui, sehingga saldo Uang Putih/Uang Merah ikut bergerak dan
-- muncul di halaman Transaksi. Tidak ada reservasi uang: saldo hanya
-- diperiksa saat pengajuan dan saat ACC.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom uang
-- ------------------------------------------------------------
alter table public.business_deals
  add column if not exists money_direction public.business_direction,
  add column if not exists money_currency public.treasury_account_code,
  add column if not exists money_amount numeric(14, 2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'business_deals_money_check'
      and conrelid = 'public.business_deals'::regclass
  ) then
    alter table public.business_deals
      add constraint business_deals_money_check check (
        (
          money_direction is null
          and money_currency is null
          and money_amount is null
        )
        or (
          money_direction is not null
          and money_currency is not null
          and money_amount is not null
          and money_amount > 0
        )
      );
  end if;
end
$$;

comment on column public.business_deals.money_direction is
  'keluar = organisasi membayar, masuk = organisasi menerima uang.';
comment on column public.business_deals.money_currency is
  'Akun brankas uang: putih atau merah.';
comment on column public.business_deals.money_amount is
  'Nominal uang pada transaksi bisnis; null bila murni barter.';

-- ------------------------------------------------------------
-- 2. submit_business_deal — menerima bagian uang
--
-- Tanda tangan lama (4 argumen) dihapus agar PostgREST tidak punya
-- dua kandidat fungsi dengan nama sama.
-- ------------------------------------------------------------
drop function if exists public.submit_business_deal(text, jsonb, jsonb, text);

create or replace function public.submit_business_deal(
  p_partner_name text,
  p_out jsonb,
  p_in jsonb,
  p_note text default null,
  p_money_direction text default null,
  p_money_currency text default null,
  p_money_amount numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_partner text := btrim(coalesce(p_partner_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_out jsonb := coalesce(p_out, '[]'::jsonb);
  v_in jsonb := coalesce(p_in, '[]'::jsonb);
  v_money_direction_text text :=
    nullif(btrim(lower(coalesce(p_money_direction, ''))), '');
  v_money_currency_text text :=
    nullif(btrim(lower(coalesce(p_money_currency, ''))), '');
  v_money_direction public.business_direction;
  v_money_currency public.treasury_account_code;
  v_account_id uuid;
  v_balance numeric(14, 2);
  v_deal_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_price numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mencatat transaksi bisnis.'
      using errcode = '42501';
  end if;

  if char_length(v_partner) < 2 or char_length(v_partner) > 80 then
    raise exception 'Nama kelompok mitra harus 2–80 karakter.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_out) <> 'array' or jsonb_typeof(v_in) <> 'array' then
    raise exception 'Daftar barang tidak valid.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) + jsonb_array_length(v_in) = 0
     and p_money_amount is null then
    raise exception 'Isi minimal satu barang atau uang pada transaksi.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) > 20 or jsonb_array_length(v_in) > 20 then
    raise exception 'Satu transaksi maksimal 20 jenis barang per arah.'
      using errcode = '22023';
  end if;

  -- Bagian uang: ketiganya diisi atau ketiganya kosong.
  if p_money_amount is not null
     or v_money_direction_text is not null
     or v_money_currency_text is not null then
    if p_money_amount is null
       or v_money_direction_text is null
       or v_money_currency_text is null then
      raise exception 'Uang harus lengkap: arah, jenis, dan nominal.'
        using errcode = '22023';
    end if;

    if v_money_direction_text not in ('keluar', 'masuk') then
      raise exception 'Arah uang tidak valid.'
        using errcode = '22023';
    end if;

    if v_money_currency_text not in ('putih', 'merah') then
      raise exception 'Jenis uang harus Uang Putih atau Uang Merah.'
        using errcode = '22023';
    end if;

    if p_money_amount <= 0 then
      raise exception 'Nominal uang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if p_money_amount > 9999999999 then
      raise exception 'Nominal uang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    v_money_direction := v_money_direction_text::public.business_direction;
    v_money_currency := v_money_currency_text::public.treasury_account_code;

    select a.id into v_account_id
    from public.treasury_accounts a
    where a.code = v_money_currency;

    if not found then
      raise exception 'Akun brankas uang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    -- Uang keluar diperiksa sejak pengajuan agar anggota tidak
    -- menunggu verifikasi untuk transaksi yang pasti gagal.
    if v_money_direction = 'keluar' then
      v_balance := public.treasury_balance(v_account_id);
      if v_balance < p_money_amount then
        raise exception 'Saldo % tidak mencukupi: tersedia %, dibutuhkan %.',
          case when v_money_currency = 'putih' then 'Uang Putih' else 'Uang Merah' end,
          v_balance, p_money_amount
          using errcode = '23514';
      end if;
    end if;
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      'keluar'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_out) as entry
    group by 1
    union all
    select
      (entry ->> 'item_id')::uuid as item_id,
      'masuk'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_in) as entry
    group by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada transaksi tidak valid.'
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

    -- Kunci baris barang agar dua transaksi serentak tidak mengambil
    -- stok yang sama.
    select
      i.id, i.name, i.unit, i.is_active, i.pack_contents,
      i.deposit_price, i.sell_price, i.sell_price_kotor,
      c.name as category_name
    into v_item
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = v_row.item_id
    for update of i;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sedang tidak aktif.', v_item.name
        using errcode = '22023';
    end if;

    -- Cakupan menu Bisnis: tiga paketan olahan + seluruh Prepare
    -- dan Attachment.
    if not public.business_item_allowed(v_item.id) then
      raise exception 'Menu Bisnis hanya untuk Paketan Jamur, Paketan Singkong, Paketan Borax, serta barang Prepare dan Attachment.'
        using errcode = '22023';
    end if;

    -- Paket tidak punya stok sendiri: stoknya milik komponen. Memilih paket
    -- akan membuat stok hantu, jadi arahkan ke komponennya.
    if exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_item.id
    ) then
      raise exception 'Paket "%" tidak punya stok sendiri. Pilih barang komponennya.',
        v_item.name
        using errcode = '22023';
    end if;

    -- Harga per pcs saat ini, dipakai sebagai pembanding nilai barter.
    v_price := null;
    if coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor) is not null then
      v_price := round(
        coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor)
          / public.item_pack_size(v_item.pack_contents),
        2
      );
    end if;

    if v_row.direction = 'keluar' then
      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_row.item_id;

      v_reserved := public.reserved_stock_of(v_row.item_id)
        + public.crafting_reserved_stock_of(v_row.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_row.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.name, greatest(v_available, 0), v_row.quantity
          using errcode = '23514';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit,
      'direction', v_row.direction,
      'quantity', v_row.quantity,
      'unit_price', v_price
    );
  end loop;

  insert into public.business_deals (
    partner_name, note, user_id,
    money_direction, money_currency, money_amount
  )
  values (
    v_partner, v_note, v_actor,
    v_money_direction, v_money_currency, p_money_amount
  )
  returning id into v_deal_id;

  insert into public.business_deal_items (
    deal_id, item_id, item_name, unit, direction, quantity, unit_price
  )
  select
    v_deal_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'direction')::public.business_direction,
    (line ->> 'quantity')::integer,
    nullif(line ->> 'unit_price', '')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.submit',
    'business_deals',
    v_deal_id,
    null,
    jsonb_build_object(
      'partner_name', v_partner,
      'note', v_note,
      'status', 'menunggu',
      'money_direction', v_money_direction,
      'money_currency', v_money_currency,
      'money_amount', p_money_amount,
      'items', v_lines
    )
  );

  return v_deal_id;
end;
$$;

revoke all on function public.submit_business_deal(
  text, jsonb, jsonb, text, text, text, numeric
) from public, anon;
grant execute on function public.submit_business_deal(
  text, jsonb, jsonb, text, text, text, numeric
) to authenticated;

-- ------------------------------------------------------------
-- 3. decide_business_deal — ikut memindahkan uang
-- ------------------------------------------------------------
create or replace function public.decide_business_deal(
  p_deal_id uuid,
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
  v_deal public.business_deals;
  v_line record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_account_id uuid;
  v_balance numeric(14, 2);
  v_money_label text;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat memproses transaksi bisnis.'
      using errcode = '42501';
  end if;

  if not public.has_permission('orders.review') then
    raise exception 'Kamu tidak memiliki izin menyetujui transaksi bisnis.'
      using errcode = '42501';
  end if;

  select * into v_deal
  from public.business_deals
  where id = p_deal_id
  for update;

  if not found then
    raise exception 'Transaksi bisnis tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deal.status <> 'menunggu' then
    raise exception 'Transaksi bisnis ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deal.user_id = v_actor then
    raise exception 'Tidak dapat memproses transaksi sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_deal);

  if p_approve then
    -- Status berubah lebih dulu agar cadangan transaksi ini lepas
    -- sebelum stok fisik dipotong.
    update public.business_deals
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_deal_id;

    -- Barang keluar: potong stok.
    for v_line in
      select bi.item_id, bi.item_name, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'keluar'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_line.item_id;

      v_reserved := public.reserved_stock_of(v_line.item_id)
        + public.crafting_reserved_stock_of(v_line.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_line.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_line.item_name, greatest(v_available, 0), v_line.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_out',
        -v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis keluar ke ' || v_deal.partner_name
      );
    end loop;

    -- Barang masuk: tambah stok.
    for v_line in
      select bi.item_id, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'masuk'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_in',
        v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis masuk dari ' || v_deal.partner_name
      );
    end loop;

    -- Uang: catat ke brankas uang yang sesuai.
    if v_deal.money_amount is not null then
      select a.id into v_account_id
      from public.treasury_accounts a
      where a.code = v_deal.money_currency
      for update;

      if not found then
        raise exception 'Akun brankas uang tidak ditemukan.'
          using errcode = 'P0002';
      end if;

      v_money_label :=
        case when v_deal.money_currency = 'putih'
          then 'Uang Putih' else 'Uang Merah' end;

      if v_deal.money_direction = 'keluar' then
        v_balance := public.treasury_balance(v_account_id);
        if v_balance < v_deal.money_amount then
          raise exception 'Saldo % tidak mencukupi: tersedia %, dibutuhkan %.',
            v_money_label, v_balance, v_deal.money_amount
            using errcode = '23514';
        end if;
      end if;

      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at
      )
      values (
        v_account_id,
        case
          when v_deal.money_direction = 'keluar'
            then 'keluar'::public.treasury_transaction_type
          else 'masuk'::public.treasury_transaction_type
        end,
        'disetujui'::public.treasury_transaction_status,
        v_deal.money_amount,
        left(
          'Bisnis ' || v_money_label || ': ' || v_deal.partner_name,
          300
        ),
        left(p_deal_id::text, 100),
        v_actor,
        v_actor,
        now()
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.business_deals
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deal_id;
  end if;

  select to_jsonb(bd) into v_after
  from public.business_deals bd
  where bd.id = p_deal_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'business.approve' else 'business.reject' end,
    'business_deals',
    p_deal_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_business_deal(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_business_deal(uuid, boolean, text)
  to authenticated;

notify pgrst, 'reload schema';
