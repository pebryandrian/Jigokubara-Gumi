-- ============================================================
-- Jigokubara-Gumi — Fase 5
-- 0015: RPC atomik setoran dan payroll
-- ============================================================

-- ------------------------------------------------------------
-- save_deposit_rule — tetapkan barang wajib setor
-- ------------------------------------------------------------
create or replace function public.save_deposit_rule(
  p_item_id uuid,
  p_target_quantity integer,
  p_period public.deposit_period,
  p_is_active boolean default true,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
  v_item_name text;
begin
  if v_actor is null or not public.has_permission('deposits.rules') then
    raise exception 'Kamu tidak memiliki izin mengatur aturan setoran.'
      using errcode = '42501';
  end if;

  if p_target_quantity is null or p_target_quantity <= 0 then
    raise exception 'Target setoran harus lebih dari nol.'
      using errcode = '22023';
  end if;

  select i.name into v_item_name
  from public.items i
  where i.id = p_item_id;

  if v_item_name is null then
    raise exception 'Barang tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  select to_jsonb(r) into v_before
  from public.deposit_rules r
  where r.item_id = p_item_id
  for update;

  insert into public.deposit_rules (
    item_id, target_quantity, period, is_active, note, created_by
  )
  values (
    p_item_id,
    p_target_quantity,
    coalesce(p_period, 'mingguan'),
    coalesce(p_is_active, true),
    nullif(btrim(coalesce(p_note, '')), ''),
    v_actor
  )
  on conflict (item_id) do update
  set target_quantity = excluded.target_quantity,
      period = excluded.period,
      is_active = excluded.is_active,
      note = excluded.note
  returning id into v_id;

  select to_jsonb(r) into v_after
  from public.deposit_rules r
  where r.id = v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when v_before is null then 'deposit_rule.create' else 'deposit_rule.update' end,
    'deposit_rules',
    v_id,
    v_before,
    v_after
  );

  return v_id;
end;
$$;

revoke all on function public.save_deposit_rule(
  uuid, integer, public.deposit_period, boolean, text
) from public, anon;
grant execute on function public.save_deposit_rule(
  uuid, integer, public.deposit_period, boolean, text
) to authenticated;

-- ------------------------------------------------------------
-- delete_deposit_rule
-- ------------------------------------------------------------
create or replace function public.delete_deposit_rule(p_rule_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.rules') then
    raise exception 'Kamu tidak memiliki izin mengatur aturan setoran.'
      using errcode = '42501';
  end if;

  select to_jsonb(r) into v_before
  from public.deposit_rules r
  where r.id = p_rule_id
  for update;

  if v_before is null then
    raise exception 'Aturan setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  delete from public.deposit_rules where id = p_rule_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'deposit_rule.delete', 'deposit_rules', p_rule_id, v_before, null);
end;
$$;

revoke all on function public.delete_deposit_rule(uuid) from public, anon;
grant execute on function public.delete_deposit_rule(uuid) to authenticated;

-- ------------------------------------------------------------
-- submit_deposit — anggota melaporkan setoran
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

  select * into v_rule
  from public.deposit_rules
  where item_id = p_item_id
    and is_active;

  if not found then
    raise exception 'Barang ini tidak termasuk daftar wajib setor.'
      using errcode = '22023';
  end if;

  if v_item.deposit_price is null then
    raise exception 'Harga setor "%" belum ditentukan. Hubungi pengelola.',
      v_item.name
      using errcode = '22023';
  end if;

  select * into v_bounds
  from public.deposit_period_bounds(v_rule.period, null);

  v_value := round(v_item.deposit_price * p_quantity, 2);

  insert into public.deposits (
    user_id, item_id, rule_id, quantity, unit_price, value,
    status, period_start, period_end, note
  )
  values (
    v_actor, p_item_id, v_rule.id, p_quantity, v_item.deposit_price, v_value,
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
      'period', v_rule.period::text,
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
-- verify_deposit — menambah stok dan nilai pendapatan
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

  select i.name into v_item_name from public.items i where i.id = v_deposit.item_id;

  v_before := to_jsonb(v_deposit);

  if p_approve then
    update public.deposits
    set status = 'diverifikasi',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = null
    where id = p_deposit_id;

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

-- ------------------------------------------------------------
-- pay_payroll — tandai pendapatan dibayar dan kunci setorannya
-- ------------------------------------------------------------
create or replace function public.pay_payroll(
  p_user_id uuid,
  p_note text default null,
  p_deposit_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_total numeric(14, 2);
  v_count integer;
  v_payroll_id uuid;
  v_ids uuid[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_actor is null or not public.has_permission('payroll.pay') then
    raise exception 'Kamu tidak memiliki izin membayar pendapatan.'
      using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'Tidak dapat membayar pendapatan sendiri.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = p_user_id and p.status = 'active'
  ) then
    raise exception 'Anggota tidak ditemukan atau belum aktif.'
      using errcode = 'P0002';
  end if;

  -- Kunci baris setoran yang akan dibayar, lalu hitung totalnya.
  select array_agg(d.id)
  into v_ids
  from (
    select d.id
    from public.deposits d
    where d.user_id = p_user_id
      and d.status = 'diverifikasi'
      and d.payroll_id is null
      and (p_deposit_ids is null or d.id = any (p_deposit_ids))
    for update
  ) d;

  if v_ids is null then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  select coalesce(sum(d.value), 0)::numeric(14, 2), count(*)::integer
  into v_total, v_count
  from public.deposits d
  where d.id = any (v_ids);

  if v_count = 0 then
    raise exception 'Tidak ada setoran terverifikasi yang belum dibayar.'
      using errcode = '22023';
  end if;

  if v_total <= 0 then
    raise exception 'Total pendapatan nol; periksa harga setor barang.'
      using errcode = '22023';
  end if;

  insert into public.payrolls (user_id, total_amount, deposit_count, paid_by, note)
  values (p_user_id, v_total, v_count, v_actor, v_note)
  returning id into v_payroll_id;

  update public.deposits
  set payroll_id = v_payroll_id
  where id = any (v_ids);

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'payroll.pay',
    'payrolls',
    v_payroll_id,
    null,
    jsonb_build_object(
      'user_id', p_user_id,
      'total_amount', v_total,
      'deposit_count', v_count,
      'note', v_note
    )
  );

  return v_payroll_id;
end;
$$;

revoke all on function public.pay_payroll(uuid, text, uuid[]) from public, anon;
grant execute on function public.pay_payroll(uuid, text, uuid[]) to authenticated;

notify pgrst, 'reload schema';
