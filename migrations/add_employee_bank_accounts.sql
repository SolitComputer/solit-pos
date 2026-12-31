-- ═══════════════════════════════════════════════════════════════════════════
-- Fitur "Data Rekening" karyawan di Slip Gaji
--
-- 1. employee_bank_accounts        → rekening aktif, satu baris per karyawan
-- 2. employee_bank_account_history → riwayat perubahan (siapa, kapan, lama, baru)
-- 3. salary_slip_bank_snapshots    → salinan rekening per slip FINAL
--
-- Salinan sengaja TIDAK jadi kolom di salary_slips, karena API slip dan halaman
-- receipt karyawan memakai select("*") sehingga nomornya akan ikut terkirim.
--
-- Aman dijalankan berulang (idempotent). Jalankan di Supabase SQL Editor
-- SEBELUM deploy kode. Kalau ada langkah yang gagal, semuanya dibatalkan.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Rekening aktif per karyawan ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.employee_bank_accounts (
  user_id        uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  bank_name      text NOT NULL CHECK (btrim(bank_name) <> ''),
  account_number text NOT NULL CHECK (account_number ~ '^[0-9]+$'),
  account_holder text NOT NULL CHECK (btrim(account_holder) <> ''),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     uuid REFERENCES public.users(id) ON DELETE SET NULL
);

-- ─── 2. Riwayat perubahan rekening ───────────────────────────────────────────
-- changed_by_name disimpan supaya nama pengubah tetap terbaca walau akunnya
-- sudah dihapus (changed_by menjadi NULL).
CREATE TABLE IF NOT EXISTS public.employee_bank_account_history (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  old_bank_name      text,
  old_account_number text,
  old_account_holder text,
  new_bank_name      text NOT NULL,
  new_account_number text NOT NULL,
  new_account_holder text NOT NULL,
  changed_by         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  changed_by_name    text,
  changed_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_bank_account_history_user_idx
  ON public.employee_bank_account_history (user_id, changed_at DESC);

-- ─── 3. Salinan rekening per slip ────────────────────────────────────────────
-- captured_by hanya terisi kalau salinan diganti lewat tombol "Perbarui rekening".
CREATE TABLE IF NOT EXISTS public.salary_slip_bank_snapshots (
  slip_id        uuid PRIMARY KEY REFERENCES public.salary_slips(id) ON DELETE CASCADE,
  bank_name      text NOT NULL,
  account_number text NOT NULL,
  account_holder text NOT NULL,
  captured_at    timestamptz NOT NULL DEFAULT now(),
  captured_by    uuid REFERENCES public.users(id) ON DELETE SET NULL
);

-- ─── 4. Keamanan tabel: hanya service_role ───────────────────────────────────
-- RLS aktif tanpa policy = anon/authenticated tidak bisa membaca apa pun.
ALTER TABLE public.employee_bank_accounts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_bank_account_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_slip_bank_snapshots    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.employee_bank_accounts        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.employee_bank_account_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.salary_slip_bank_snapshots    FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.employee_bank_accounts        TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.employee_bank_account_history TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.salary_slip_bank_snapshots    TO service_role;

-- ─── 5. Simpan rekening + riwayat dalam satu transaksi ───────────────────────
-- Return false kalau datanya sama persis (riwayat tidak ditambah).
CREATE OR REPLACE FUNCTION public.save_employee_bank_account(
  p_user_id        uuid,
  p_bank_name      text,
  p_account_number text,
  p_account_holder text,
  p_actor_id       uuid,
  p_actor_name     text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_old public.employee_bank_accounts%ROWTYPE;
BEGIN
  -- Dua orang menyimpan karyawan yang sama bersamaan → antre, riwayat tetap urut.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('employee_bank_account:' || p_user_id::text, 0)
  );

  SELECT * INTO v_old
  FROM public.employee_bank_accounts
  WHERE user_id = p_user_id;

  IF FOUND
     AND v_old.bank_name = p_bank_name
     AND v_old.account_number = p_account_number
     AND v_old.account_holder = p_account_holder THEN
    RETURN false;
  END IF;

  INSERT INTO public.employee_bank_accounts AS a
    (user_id, bank_name, account_number, account_holder, updated_by)
  VALUES
    (p_user_id, p_bank_name, p_account_number, p_account_holder, p_actor_id)
  ON CONFLICT (user_id) DO UPDATE
    SET bank_name      = EXCLUDED.bank_name,
        account_number = EXCLUDED.account_number,
        account_holder = EXCLUDED.account_holder,
        updated_by     = EXCLUDED.updated_by,
        updated_at     = pg_catalog.now();

  INSERT INTO public.employee_bank_account_history
    (user_id,
     old_bank_name, old_account_number, old_account_holder,
     new_bank_name, new_account_number, new_account_holder,
     changed_by, changed_by_name)
  VALUES
    (p_user_id,
     v_old.bank_name, v_old.account_number, v_old.account_holder,
     p_bank_name, p_account_number, p_account_holder,
     p_actor_id, p_actor_name);

  RETURN true;
END;
$$;

-- ─── 6. Tombol "Perbarui rekening" (role ADMIN dicek di API) ─────────────────
-- Hanya menulis tabel salinan. Baris salary_slips cuma dikunci, tidak diubah.
CREATE OR REPLACE FUNCTION public.refresh_salary_slip_bank_snapshot(
  p_slip_id  uuid,
  p_actor_id uuid
) RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_status  text;
BEGIN
  SELECT s.user_id, s.status::text INTO v_user_id, v_status
  FROM public.salary_slips s
  WHERE s.id = p_slip_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'SLIP_NOT_FOUND';
  END IF;
  IF v_status IS DISTINCT FROM 'FINALIZED' THEN
    RETURN 'SLIP_NOT_FINAL';
  END IF;

  INSERT INTO public.salary_slip_bank_snapshots
    (slip_id, bank_name, account_number, account_holder, captured_by)
  SELECT p_slip_id, a.bank_name, a.account_number, a.account_holder, p_actor_id
  FROM public.employee_bank_accounts a
  WHERE a.user_id = v_user_id
  ON CONFLICT (slip_id) DO UPDATE
    SET bank_name      = EXCLUDED.bank_name,
        account_number = EXCLUDED.account_number,
        account_holder = EXCLUDED.account_holder,
        captured_by    = EXCLUDED.captured_by,
        captured_at    = pg_catalog.now();

  IF NOT FOUND THEN
    RETURN 'ACCOUNT_EMPTY';
  END IF;
  RETURN 'OK';
END;
$$;

-- ─── 7. Trigger: salin rekening saat slip menjadi FINALIZED ──────────────────
-- Berlaku untuk semua jalur: Finalisasi, kirim satuan, kirim massal, dan slip
-- yang langsung di-INSERT dengan status FINALIZED.
--   → FINALIZED : salin rekening saat ini (kosong = tanpa salinan).
--   FINALIZED → status lain : hapus salinan, dibuat lagi saat final berikutnya.
--   FINALIZED → FINALIZED (mis. slip final dikirim) : salinan tidak disentuh.
--
-- SECURITY DEFINER supaya salinan tetap jalan apa pun role yang mengubah slip.
-- Semua error ditangkap: finalisasi TIDAK PERNAH gagal gara-gara rekening.
-- WARNING hanya memuat id slip + SQLSTATE; SQLERRM tidak ditulis karena bisa
-- memuat isi data.
CREATE OR REPLACE FUNCTION public.trg_salary_slip_bank_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
      RETURN NULL;
    END IF;
  END IF;

  BEGIN
    DELETE FROM public.salary_slip_bank_snapshots WHERE slip_id = NEW.id;

    IF NEW.status::text = 'FINALIZED' THEN
      INSERT INTO public.salary_slip_bank_snapshots
        (slip_id, bank_name, account_number, account_holder)
      SELECT NEW.id, a.bank_name, a.account_number, a.account_holder
      FROM public.employee_bank_accounts a
      WHERE a.user_id = NEW.user_id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Salinan rekening slip % gagal diproses (SQLSTATE %)', NEW.id, SQLSTATE;
  END;

  RETURN NULL; -- AFTER trigger: nilai return diabaikan
END;
$$;

DROP TRIGGER IF EXISTS salary_slip_bank_snapshot ON public.salary_slips;
CREATE TRIGGER salary_slip_bank_snapshot
  AFTER INSERT OR UPDATE OF status ON public.salary_slips
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_salary_slip_bank_snapshot();

-- ─── 8. Keamanan function: hanya service_role ────────────────────────────────
REVOKE ALL ON FUNCTION public.save_employee_bank_account(uuid, text, text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_salary_slip_bank_snapshot(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_salary_slip_bank_snapshot()
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_employee_bank_account(uuid, text, text, text, uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_salary_slip_bank_snapshot(uuid, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.trg_salary_slip_bank_snapshot()
  TO service_role;

COMMIT;

-- ─── 9. Reload schema cache PostgREST ────────────────────────────────────────
NOTIFY pgrst, 'reload schema';
