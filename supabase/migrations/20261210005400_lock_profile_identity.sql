-- ============================================================
-- 0054 - Nama IC & username tidak dapat diubah sendiri
--
-- Keputusan pengguna: halaman Profil Saya hanya untuk mengganti
-- kata sandi. Nama IC dan username harus tetap agar anggota mudah
-- dikenali; hanya Oyabun (untuk akun lain) atau admin yang boleh
-- mengubahnya.
--
-- Perubahan
--   1. Hapus RPC update_my_profile.
--   2. Perketat trigger protect_profile_privileges: perubahan
--      ic_name dan username ikut dijaga seperti status, jabatan,
--      dan kolom persetujuan. UPDATE langsung oleh anggota sendiri
--      ditolak.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

drop function if exists public.update_my_profile(text, text);

create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allowed boolean;
  v_is_self boolean;
begin
  if new.id is distinct from old.id then
    raise exception 'ID profil tidak boleh diubah.'
      using errcode = '42501';
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'Tanggal pendaftaran tidak boleh diubah.'
      using errcode = '42501';
  end if;

  if new.ic_name is distinct from old.ic_name
     or new.username is distinct from old.username
     or new.status is distinct from old.status
     or new.rank_id is distinct from old.rank_id
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.rejection_reason is distinct from old.rejection_reason then

    v_is_self := auth.uid() is not null and old.id = auth.uid();

    -- User (termasuk Oyabun) tidak boleh mengubah kolom terjaga akunnya
    -- sendiri lewat UPDATE langsung. Perubahan oleh Oyabun untuk akun lain
    -- tetap diizinkan, dan proses SQL administratif tetap berjalan.
    v_allowed :=
      (public.is_oyabun() and not v_is_self)
      or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (
        auth.uid() is null
        and session_user in ('postgres', 'supabase_admin')
      );

    if not v_allowed then
      raise exception 'Nama IC, username, status, jabatan, dan kolom persetujuan hanya dapat diubah oleh Oyabun.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect_privileges on public.profiles;
create trigger profiles_protect_privileges
before update on public.profiles
for each row execute function public.protect_profile_privileges();

notify pgrst, 'reload schema';
