-- ============================================================
-- 0047 — Bukti gambar untuk lapor setoran satu barang
-- submit_deposit menerima p_proof_path opsional, sama seperti
-- submit_deposits. Bukti harus berada di folder milik pengunggah.
-- ============================================================

drop function if exists public.submit_deposit(uuid, integer, text, text);

create or replace function public.submit_deposit(
  p_item_id uuid,
  p_quantity integer,
  p_note text default null,
  p_payment_status text default 'hutang',
  p_proof_path text default null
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
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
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

  -- Bukti harus berada di folder milik pengunggah.
  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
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
    status, period_start, period_end, note, proof_path, payment_status
  )
  values (
    v_actor, p_item_id, v_rule_id, p_quantity, v_item.deposit_price, v_value,
    'menunggu', v_bounds.period_start, v_bounds.period_end, v_note, v_proof,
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
      'payment_status', v_payment::text,
      'has_proof', v_proof is not null
    )
  );

  return v_id;
end;
$$;

revoke all on function public.submit_deposit(uuid, integer, text, text, text)
  from public, anon;
grant execute on function public.submit_deposit(uuid, integer, text, text, text)
  to authenticated;
