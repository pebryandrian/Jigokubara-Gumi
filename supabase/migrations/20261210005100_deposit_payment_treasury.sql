-- ============================================================
-- 0051 - Pembayaran setoran otomatis mengurangi saldo brankas
--
-- Keputusan pengguna: saat setoran sudah diverifikasi dan
-- ditandai lunas, uang di brankas harus berkurang otomatis.
-- Sebelumnya pengurangan hanya dicatat manual lewat menu
-- transaksi keuangan.
--
-- Aturan
--   * Setoran berstatus 'diverifikasi' yang sudah dibayar
--     (payment_status = 'lunas' atau punya payroll_id) dicatat
--     sebagai satu transaksi `keluar` berstatus `disetujui`
--     sebesar deposits.value.
--   * Akun mengikuti mata uang barang: barang `kotor` (Barang
--     Haram) dibayar dari Uang Merah, barang `bersih` dari
--     Uang Putih. Sama seperti pemetaan harga jual di order.
--   * Setoran yang masih `menunggu` atau `ditolak` tidak pernah
--     mengurangi saldo. Setoran lunas yang ditolak tidak dicatat.
--   * Semua jalur pelunasan ikut tercatat karena trigger menempel
--     di tabel deposits: verifikasi setoran lunas, "Tandai lunas"
--     (settle_deposit_payment), dan Payroll (pay_payroll).
--   * Satu setoran maksimal satu baris transaksi, dijaga indeks
--     unik, sehingga verifikasi/pelunasan berulang tidak
--     menggandakan pengeluaran.
--   * Saldo tidak dicek di sini: verifikasi setoran tidak boleh
--     gagal hanya karena brankas sedang kosong. Bila saldo kurang,
--     buku besar menampilkan saldo negatif sebagai penanda.
--   * Setoran lama yang sudah diverifikasi dan lunas tidak diisi
--     ulang (mulai dari pelunasan berikutnya), agar tidak dobel
--     dengan pengeluaran manual yang mungkin sudah dicatat.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kolom penaut ke setoran
--    Tanpa FK (seperti order_id) agar riwayat keuangan tetap
--    utuh bila data setoran dibersihkan.
-- ------------------------------------------------------------
alter table public.treasury_transactions
  add column if not exists deposit_id uuid;

comment on column public.treasury_transactions.deposit_id is
  'Setoran yang dibayar lewat transaksi otomatis ini. NULL untuk transaksi manual.';

create unique index if not exists treasury_transactions_deposit_payment_idx
  on public.treasury_transactions (deposit_id)
  where deposit_id is not null;

-- ------------------------------------------------------------
-- 2. Pencatat pengeluaran pembayaran setoran
-- ------------------------------------------------------------
create or replace function public.record_deposit_payment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_short text := upper(left(replace(new.id::text, '-', ''), 8));
  v_name text;
  v_item text;
  v_currency text;
  v_account_code text;
  v_account_id uuid;
  v_desc text;
begin
  -- Hanya setoran terverifikasi yang sudah dibayar.
  if new.status <> 'diverifikasi' then
    return new;
  end if;

  if new.payment_status <> 'lunas' and new.payroll_id is null then
    return new;
  end if;

  if coalesce(new.value, 0) <= 0 then
    return new;
  end if;

  -- Abaikan perubahan yang tidak menyentuh status verifikasi atau
  -- status pembayaran.
  if tg_op = 'UPDATE'
     and old.status is not distinct from new.status
     and old.payment_status is not distinct from new.payment_status
     and old.payroll_id is not distinct from new.payroll_id then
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

  select i.name, i.currency::text
  into v_item, v_currency
  from public.items i
  where i.id = new.item_id;

  -- Barang kotor (Barang Haram) dibayar dari Uang Merah; sisanya
  -- dari Uang Putih.
  v_account_code := case when v_currency = 'kotor' then 'merah' else 'putih' end;

  select a.id into v_account_id
  from public.treasury_accounts a
  where a.code::text = v_account_code;

  if v_account_id is null then
    raise warning 'Akun brankas % tidak ada; pembayaran setoran % dilewati.',
      v_account_code, v_short;
    return new;
  end if;

  v_desc := format(
    'Deposit #%s - %s (%s)',
    v_short,
    coalesce(v_name, 'Anggota'),
    coalesce(v_item, 'Barang')
  );

  if v_account_code = 'merah' then
    v_desc := v_desc || ' (Uang Merah)';
  end if;

  insert into public.treasury_transactions (
    account_id, type, status, amount, description, reference,
    created_by, decided_by, decided_at, deposit_id
  )
  values (
    v_account_id, 'keluar', 'disetujui', new.value, left(v_desc, 300),
    '#' || v_short, v_actor, v_actor, now(), new.id
  )
  on conflict (deposit_id) where deposit_id is not null do nothing;

  return new;
end;
$$;

revoke all on function public.record_deposit_payment() from public, anon;

-- ------------------------------------------------------------
-- 3. Pasang trigger
--    Menempel di tabel deposits agar semua jalur pelunasan
--    (verifikasi, Tandai lunas, Payroll) ikut tercatat.
-- ------------------------------------------------------------
drop trigger if exists deposits_record_payment on public.deposits;
create trigger deposits_record_payment
after insert or update of status, payment_status, payroll_id on public.deposits
for each row execute function public.record_deposit_payment();

notify pgrst, 'reload schema';
