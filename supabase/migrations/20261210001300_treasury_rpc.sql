-- ============================================================
-- Jigokubara-Gumi — Fase 4 (Treasury)
-- 0013: RPC atomik keuangan
-- ============================================================

-- ------------------------------------------------------------
-- record_treasury_transaction
-- Pemasukan, pengeluaran, dan setoran langsung disetujui.
-- ------------------------------------------------------------
create or replace function public.record_treasury_transaction(
  p_account_id uuid,
  p_type public.treasury_transaction_type,
  p_amount numeric,
  p_description text,
  p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_description text := btrim(coalesce(p_description, ''));
  v_account public.treasury_accounts;
  v_balance numeric(14, 2);
  v_id uuid;
begin
  if v_actor is null or not public.has_permission('treasury.write') then
    raise exception 'Kamu tidak memiliki izin mencatat transaksi keuangan.'
      using errcode = '42501';
  end if;

  if p_type = 'penarikan' then
    raise exception 'Penarikan harus diajukan lewat menu Ajukan Penarikan.'
      using errcode = '22023';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if p_amount > 99999999999 then
    raise exception 'Nominal melebihi batas wajar.'
      using errcode = '22023';
  end if;

  if char_length(v_description) < 3 then
    raise exception 'Keterangan transaksi wajib diisi minimal 3 karakter.'
      using errcode = '22023';
  end if;

  select * into v_account
  from public.treasury_accounts
  where id = p_account_id
  for update;

  if not found then
    raise exception 'Akun saldo tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_type = 'keluar' then
    v_balance := public.treasury_balance(p_account_id);

    if v_balance < p_amount then
      raise exception 'Saldo % tidak mencukupi: tersedia %, diminta %.',
        v_account.name, v_balance, p_amount
        using errcode = '23514';
    end if;
  end if;

  insert into public.treasury_transactions (
    account_id, type, status, amount, description, reference,
    created_by, decided_by, decided_at
  )
  values (
    p_account_id, p_type, 'disetujui', p_amount, v_description,
    nullif(btrim(coalesce(p_reference, '')), ''),
    v_actor, v_actor, now()
  )
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'treasury.' || p_type::text,
    'treasury_transactions',
    v_id,
    null,
    jsonb_build_object(
      'account', v_account.code::text,
      'type', p_type::text,
      'amount', p_amount,
      'balance_after', public.treasury_balance(p_account_id),
      'description', v_description
    )
  );

  return v_id;
end;
$$;

revoke all on function public.record_treasury_transaction(
  uuid, public.treasury_transaction_type, numeric, text, text
) from public, anon;
grant execute on function public.record_treasury_transaction(
  uuid, public.treasury_transaction_type, numeric, text, text
) to authenticated;

-- ------------------------------------------------------------
-- request_withdrawal — pengajuan penarikan (menunggu Oyabun)
-- ------------------------------------------------------------
create or replace function public.request_withdrawal(
  p_account_id uuid,
  p_amount numeric,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_description text := btrim(coalesce(p_description, ''));
  v_account public.treasury_accounts;
  v_balance numeric(14, 2);
  v_id uuid;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengajukan penarikan.'
      using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal harus lebih dari nol.'
      using errcode = '22023';
  end if;

  if char_length(v_description) < 3 then
    raise exception 'Keperluan penarikan wajib diisi minimal 3 karakter.'
      using errcode = '22023';
  end if;

  select * into v_account
  from public.treasury_accounts
  where id = p_account_id;

  if not found then
    raise exception 'Akun saldo tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  v_balance := public.treasury_balance(p_account_id);

  if v_balance < p_amount then
    raise exception 'Saldo % tidak mencukupi: tersedia %, diminta %.',
      v_account.name, v_balance, p_amount
      using errcode = '23514';
  end if;

  insert into public.treasury_transactions (
    account_id, type, status, amount, description, created_by
  )
  values (p_account_id, 'penarikan', 'menunggu', p_amount, v_description, v_actor)
  returning id into v_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'treasury.penarikan_request',
    'treasury_transactions',
    v_id,
    null,
    jsonb_build_object(
      'account', v_account.code::text,
      'amount', p_amount,
      'status', 'menunggu',
      'description', v_description
    )
  );

  return v_id;
end;
$$;

revoke all on function public.request_withdrawal(uuid, numeric, text)
  from public, anon;
grant execute on function public.request_withdrawal(uuid, numeric, text)
  to authenticated;

-- ------------------------------------------------------------
-- decide_withdrawal — hanya Oyabun
-- ------------------------------------------------------------
create or replace function public.decide_withdrawal(
  p_transaction_id uuid,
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
  v_trx public.treasury_transactions;
  v_account public.treasury_accounts;
  v_balance numeric(14, 2);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.is_oyabun() then
    raise exception 'Hanya Oyabun yang dapat menyetujui atau menolak penarikan.'
      using errcode = '42501';
  end if;

  select * into v_trx
  from public.treasury_transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception 'Pengajuan penarikan tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_trx.type <> 'penarikan' then
    raise exception 'Transaksi ini bukan pengajuan penarikan.'
      using errcode = '22023';
  end if;

  if v_trx.status <> 'menunggu' then
    raise exception 'Pengajuan ini sudah diputuskan sebelumnya.'
      using errcode = '22023';
  end if;

  select * into v_account
  from public.treasury_accounts
  where id = v_trx.account_id;

  v_before := to_jsonb(v_trx);

  if p_approve then
    v_balance := public.treasury_balance(v_trx.account_id);

    if v_balance < v_trx.amount then
      raise exception 'Saldo % tidak mencukupi: tersedia %, diminta %.',
        v_account.name, v_balance, v_trx.amount
        using errcode = '23514';
    end if;

    update public.treasury_transactions
    set status = 'disetujui',
        decided_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_transaction_id;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.treasury_transactions
    set status = 'ditolak',
        decided_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_transaction_id;
  end if;

  select to_jsonb(t) into v_after
  from public.treasury_transactions t
  where t.id = p_transaction_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case
      when p_approve then 'treasury.penarikan_approve'
      else 'treasury.penarikan_reject'
    end,
    'treasury_transactions',
    p_transaction_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_withdrawal(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_withdrawal(uuid, boolean, text)
  to authenticated;

-- ------------------------------------------------------------
-- cancel_withdrawal — pemilik membatalkan pengajuan
-- ------------------------------------------------------------
create or replace function public.cancel_withdrawal(p_transaction_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_trx public.treasury_transactions;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_trx
  from public.treasury_transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception 'Pengajuan penarikan tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_trx.type <> 'penarikan' then
    raise exception 'Transaksi ini bukan pengajuan penarikan.'
      using errcode = '22023';
  end if;

  if v_trx.created_by <> v_actor and not public.is_oyabun() then
    raise exception 'Hanya pengaju atau Oyabun yang dapat membatalkan penarikan.'
      using errcode = '42501';
  end if;

  if v_trx.status <> 'menunggu' then
    raise exception 'Hanya pengajuan yang masih menunggu dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_trx);

  update public.treasury_transactions
  set status = 'ditolak',
      decided_by = v_actor,
      decided_at = now(),
      rejection_reason = 'Dibatalkan oleh pengaju.'
  where id = p_transaction_id;

  select to_jsonb(t) into v_after
  from public.treasury_transactions t
  where t.id = p_transaction_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'treasury.penarikan_cancel',
    'treasury_transactions',
    p_transaction_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.cancel_withdrawal(uuid) from public, anon;
grant execute on function public.cancel_withdrawal(uuid) to authenticated;

notify pgrst, 'reload schema';
