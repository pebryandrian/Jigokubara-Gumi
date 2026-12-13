-- ============================================================
-- Jigokubara-Gumi — Pemasukan Withdraw Otomatis
-- 0046: saldo Uang Putih/Merah bertambah saat pembayaran selesai
--
-- Keputusan pengguna: withdraw baru menambah saldo brankas ketika
-- pembayarannya benar-benar selesai, bukan saat barang diserahkan.
--
--   * Order lunas saat diajukan → pemasukan dicatat saat ACC.
--   * Order hutang              → belum menambah saldo; pemasukan
--     dicatat ketika Waka menekan "Tandai lunas".
--   * Order ditolak/dibatalkan/menunggu tidak pernah menambah saldo.
--   * Withdraw lama tidak diisi ulang (mulai dari withdraw berikutnya).
--
-- Pemasukan dicatat per akun: `total_bersih` → Uang Putih,
-- `total_kotor` → Uang Merah. Satu order maksimal satu baris per
-- akun, dijaga indeks unik, sehingga ACC berulang atau klik
-- "Tandai lunas" dua kali tidak menggandakan saldo.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom penaut ke order
--    Tanpa FK (seperti created_by) agar riwayat keuangan tetap
--    utuh bila order dibersihkan.
-- ------------------------------------------------------------
alter table public.treasury_transactions
  add column if not exists order_id uuid;

comment on column public.treasury_transactions.order_id is
  'Order withdraw yang menjadi sumber pemasukan otomatis. NULL untuk transaksi manual.';

create unique index if not exists treasury_transactions_order_income_idx
  on public.treasury_transactions (order_id, account_id)
  where order_id is not null;

-- ------------------------------------------------------------
-- 2. Pencatat pemasukan withdraw
-- ------------------------------------------------------------
create or replace function public.record_order_income()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_putih uuid;
  v_merah uuid;
  v_name text;
  v_short text := upper(left(replace(new.id::text, '-', ''), 8));
  v_desc text;
begin
  -- Hanya order yang sudah disetujui dan sudah dibayar.
  if new.status not in ('disetujui', 'selesai')
     or new.payment_status <> 'lunas' then
    return new;
  end if;

  -- Abaikan perubahan yang tidak menyentuh status pembayaran.
  if tg_op = 'UPDATE'
     and old.status is not distinct from new.status
     and old.payment_status is not distinct from new.payment_status then
    return new;
  end if;

  select coalesce(
    nullif(btrim(p.ic_name), ''),
    nullif(btrim(p.username), ''),
    'Anggota'
  )
  into v_name
  from public.profiles p
  where p.id = new.user_id;

  v_desc := left(
    format('Withdraw #%s - %s', v_short, coalesce(v_name, 'Anggota')),
    300
  );

  -- Uang Putih
  if coalesce(new.total_bersih, 0) > 0 then
    select id into v_putih
    from public.treasury_accounts
    where code = 'putih';

    if v_putih is null then
      raise warning 'Akun Uang Putih tidak ada; pemasukan withdraw % dilewati.',
        v_short;
    else
      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at, order_id
      )
      values (
        v_putih, 'masuk', 'disetujui', new.total_bersih, v_desc, '#' || v_short,
        v_actor, v_actor, now(), new.id
      )
      on conflict (order_id, account_id) where order_id is not null do nothing;
    end if;
  end if;

  -- Uang Merah
  if coalesce(new.total_kotor, 0) > 0 then
    select id into v_merah
    from public.treasury_accounts
    where code = 'merah';

    if v_merah is null then
      raise warning 'Akun Uang Merah tidak ada; pemasukan withdraw % dilewati.',
        v_short;
    else
      insert into public.treasury_transactions (
        account_id, type, status, amount, description, reference,
        created_by, decided_by, decided_at, order_id
      )
      values (
        v_merah, 'masuk', 'disetujui', new.total_kotor,
        left(v_desc || ' (Uang Merah)', 300), '#' || v_short,
        v_actor, v_actor, now(), new.id
      )
      on conflict (order_id, account_id) where order_id is not null do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.record_order_income() from public, anon;

-- ------------------------------------------------------------
-- 3. Pasang trigger
--    Menempel pada tabel orders, bukan pada decide_order, agar
--    "Tandai lunas" (settle_order_payment) ikut tercatat tanpa
--    menduplikasi badan fungsi RPC.
-- ------------------------------------------------------------
drop trigger if exists orders_record_income on public.orders;
create trigger orders_record_income
after insert or update of status, payment_status on public.orders
for each row execute function public.record_order_income();

notify pgrst, 'reload schema';
