-- ============================================================
-- 0050 - Setoran ditolak tidak dihitung sebagai "sudah dibayar"
--
-- Sebelumnya earnings_overview.paid_amount menjumlahkan semua
-- setoran yang berstatus lunas atau sudah ber-payroll tanpa
-- melihat status verifikasinya. Akibatnya setoran yang dikirim
-- sebagai "lunas" lalu ditolak peninjau tetap ikut terhitung di
-- kartu "Sudah dibayar" (mis. 3 x $KK600.000 terbaca
-- $KK1.800.000 padahal satu ditolak dan seharusnya $KK1.200.000).
--
-- Aturan baru: setoran berstatus 'ditolak' tidak pernah masuk
-- paid_amount. Setoran lunas yang masih menunggu verifikasi tetap
-- dihitung sudah dibayar (uangnya sudah diterima tunai saat serah
-- terima), lalu hilang dari hitungan bila ditolak.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

drop view if exists public.earnings_overview;

create view public.earnings_overview
with (security_invoker = false) as
select
  p.id as user_id,
  p.ic_name,
  p.username,
  coalesce(sum(
    case
      when d.status = 'diverifikasi'
        and d.payroll_id is null
        and d.payment_status = 'hutang' then d.value
      else 0
    end
  ), 0)::numeric(14, 2) as unpaid_amount,
  count(*) filter (
    where d.status = 'diverifikasi'
      and d.payroll_id is null
      and d.payment_status = 'hutang'
  )::integer as unpaid_count,
  coalesce(sum(
    case
      when d.status <> 'ditolak'
        and (d.payroll_id is not null or d.payment_status = 'lunas') then d.value
      else 0
    end
  ), 0)::numeric(14, 2) as paid_amount,
  count(*) filter (where d.status = 'menunggu')::integer as pending_count
from public.profiles p
left join public.deposits d on d.user_id = p.id
where p.status = 'active'
  and (
    public.has_permission('payroll.pay')
    or p.id = (select auth.uid())
  )
group by p.id, p.ic_name, p.username;

revoke all on public.earnings_overview from public, anon;
grant select on public.earnings_overview to authenticated, service_role;

notify pgrst, 'reload schema';
