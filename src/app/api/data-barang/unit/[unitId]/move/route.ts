// src/app/api/data-barang/unit/[unitId]/move/route.ts
//
// POST — Pindahkan unit ke folder tujuan ATAU ke etalase (SN Lepas).
// Body: { target_folder_id: string | null }
//
// Logic:
//   1. Validasi unit nggak OUT_STATUSES (SOLD/KELUAR/dll)
//   2. Kalau target_folder_id = null → set unit.{laptop_id/accessory_id} = NULL
//   3. Kalau target_folder_id != null:
//      a. Fetch target folder
//      b. Cek kompatibilitas 5 field pengunci STRICT (tolak kalau beda)
//      c. Kalau folder kosong (identitas NULL) → adopt identitas dari unit
//      d. Update unit.{laptop_id/accessory_id} = target_folder_id
//   4. Folder asal: cek sisa unit → kalau habis (0 unit), RESET identitas
//      folder jadi NULL (Edge 1 Opsi B — konfirmasi Rayhan 2026-11-20)

import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { UserRole } from "@/lib/permissions";

const ALLOWED_ROLES: UserRole[] = ["ADMIN", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG"];

const OUT_STATUSES = ["SOLD", "TERJUAL", "KELUAR", "RETURNED", "RESERVED", "HELD", "PACKING", "PENDING"];

interface Props { params: Promise<{ unitId: string }>; }

async function postHandler(req: NextRequest, props: Props, user: AuthUser) {
  try {
    const { unitId } = await props.params;
    const body = await req.json();
    const { target_folder_id } = body as { target_folder_id: string | null };

    // Deteksi unit — DEBUG: log error query biar ketahuan kenapa null
    console.log("[unit/move] DEBUG unitId received:", unitId);

    const { data: lapUnit, error: lapErr } = await supabaseAdmin.from("laptop_units")
      .select("*").eq("id", unitId).maybeSingle();
    if (lapErr) console.error("[unit/move] laptop_units query error:", lapErr);
    console.log("[unit/move] lapUnit result:", lapUnit ? `FOUND (SN: ${lapUnit.serial_number})` : "NULL");

    const { data: accUnit, error: accErr } = !lapUnit ? await supabaseAdmin.from("accessory_units")
      .select("*").eq("id", unitId).maybeSingle() : { data: null, error: null };
    if (accErr) console.error("[unit/move] accessory_units query error:", accErr);
    if (!lapUnit) console.log("[unit/move] accUnit result:", accUnit ? `FOUND (SN: ${accUnit.serial_number})` : "NULL");

    if (!lapUnit && !accUnit) {
      console.error("[unit/move] FINAL FAIL — both lapUnit & accUnit are null for unitId:", unitId);
      return NextResponse.json({ success: false, message: "Unit tidak ditemukan" }, { status: 404 });
    }

    const isLaptop = !!lapUnit;
    const unit = (lapUnit ?? accUnit)!;
    const unitTable = isLaptop ? "laptop_units" : "accessory_units";
    const folderTable = isLaptop ? "laptops" : "accessories";
    const fkCol = isLaptop ? "laptop_id" : "accessory_id";
    const currentFolderId = unit[fkCol] as string | null;

    // Validasi: unit bukan out-status
    if (OUT_STATUSES.includes(unit.status)) {
      return NextResponse.json({
        success: false,
        message: `Unit dengan status ${unit.status} tidak bisa dipindahkan`,
      }, { status: 400 });
    }

    // No-op: pindah ke folder yang sama
    if (currentFolderId === target_folder_id) {
      return NextResponse.json({
        success: false,
        message: "Unit sudah berada di folder tersebut",
      }, { status: 400 });
    }

    // ─── Kalau target != null: validasi folder tujuan ────────────────────
    if (target_folder_id !== null) {
      const { data: targetFolder, error: tErr } = await supabaseAdmin
        .from(folderTable).select("*").eq("id", target_folder_id).single();
      if (tErr || !targetFolder) {
        return NextResponse.json({ success: false, message: "Folder tujuan tidak ditemukan" }, { status: 404 });
      }

      // Cek: apakah folder kosong (identitas detail NULL)?
      // Folder table pakai `laptop_name` (laptops) atau `name` (accessories).
      // Unit table pakai `name` di keduanya — beda dari folder.
      const folderNameField = isLaptop ? "laptop_name" : "name";
      const unitNameField = "name"; // laptop_units DAN accessory_units sama-sama "name"
      const isEmpty = targetFolder[folderNameField] === null;

      if (isEmpty) {
        // Folder kosong: adopt identitas dari unit + validate category match
        // FIX case-insensitive: category di folder vs unit bisa beda case
        // (ex: "Charger" vs "CHARGER"). Normalize ke UPPERCASE + trim.
        if ((targetFolder.category ?? "").toUpperCase().trim() !== (unit.category ?? "").toUpperCase().trim()) {
          return NextResponse.json({
            success: false,
            message: `Kategori unit (${unit.category}) berbeda dengan folder tujuan (${targetFolder.category})`,
          }, { status: 400 });
        }

        // Adopt 5 field pengunci + field lain
        const adoptData: Record<string, any> = isLaptop ? {
          laptop_name: unit.name, // ⬅️ FIX: unit pakai `name`, folder pakai `laptop_name`
          brand: unit.brand, cpu: unit.cpu, ram: unit.ram, storage: unit.storage,
          gpu: unit.gpu, display: unit.display,
          selling_price: unit.selling_price, grade: unit.grade,
        } : {
          name: unit.name, brand: unit.brand, spec: unit.spec,
          sell_price: unit.sell_price, grade: unit.grade,
        };

        const { error: adoptErr } = await supabaseAdmin.from(folderTable)
          .update(adoptData).eq("id", target_folder_id);
        if (adoptErr) return NextResponse.json({ success: false, message: adoptErr.message }, { status: 400 });
      } else {
        // Folder isi: validasi field pengunci — SKIP kalau folder field null
        // (artinya folder belum pernah set, unit boleh fill-in). Mismatch
        // hanya trigger kalau folder DAN unit sama-sama punya value tapi beda.
        // FIX: align dengan logic units/create yang sudah di-patch.
        const mismatches: string[] = [];
        const norm = (v: unknown) => (v ?? "").toString().trim();

        // Category wajib case-insensitive match (sudah dicek di atas untuk Case B;
        // di sini unit sudah pasti match karena pakai fkCol).
        if (norm(targetFolder.category) && norm(targetFolder.category).toUpperCase() !== norm(unit.category).toUpperCase()) {
          mismatches.push("Kategori");
        }
        const fName = norm(targetFolder[folderNameField]);
        if (fName && fName !== norm(unit[unitNameField])) mismatches.push("Nama");

        const fGrade = norm(targetFolder.grade);
        if (fGrade && fGrade !== norm(unit.grade)) mismatches.push("Grade");

        if (isLaptop) {
          const fSellPrice = Number(targetFolder.selling_price) || 0;
          if (fSellPrice > 0 && fSellPrice !== (Number(unit.selling_price) || 0)) mismatches.push("Harga Jual");
          for (const col of ["cpu", "ram", "storage", "gpu", "display"] as const) {
            const fVal = norm(targetFolder[col]);
            if (fVal && fVal !== norm(unit[col])) mismatches.push(col.toUpperCase());
          }
        } else {
          const fSellPrice = Number(targetFolder.sell_price) || 0;
          if (fSellPrice > 0 && fSellPrice !== (Number(unit.sell_price) || 0)) mismatches.push("Harga Jual");
          for (const col of ["brand", "spec"] as const) {
            const fVal = norm(targetFolder[col]);
            if (fVal && fVal !== norm(unit[col])) mismatches.push(col === "brand" ? "Brand" : "Spek");
          }
        }

        if (mismatches.length > 0) {
          return NextResponse.json({
            success: false,
            message: `Spec unit tidak match dengan folder tujuan di field: ${mismatches.join(", ")}. Edit unit dulu atau pilih folder lain.`,
          }, { status: 400 });
        }
      }
    }

    // ─── Pindahkan unit ───────────────────────────────────────────────────
    // Payload dasar: ubah FK folder.
    const movePayload: Record<string, any> = { [fkCol]: target_folder_id };

    // ⬇️ FIX SN LEPAS — snapshot identitas folder ke UNIT saat unit DILEPAS.
    // Di model folder-first, identitas (merk/cpu/ram/storage/kategori/nama)
    // nyimpen di PARENT folder; kolom identitas di baris unit kosong. Begitu
    // unit dilepas (laptop_id/accessory_id = NULL), tampilan SN Lepas baca dari
    // UNIT (normalizeSnLepas) → semua kosong + "Tanpa Kategori".
    // Solusi: copy identitas folder ke unit DULU sebelum FK di-null-kan.
    // Pakai `unit.X ?? folder.X` → cuma isi field yang MASIH kosong di unit,
    // jadi unit yang sudah punya identitas sendiri (flow SN-first) tidak ditimpa.
    if (target_folder_id === null && currentFolderId) {
      const { data: srcFolder } = await supabaseAdmin
        .from(folderTable).select("*").eq("id", currentFolderId).maybeSingle();
      if (srcFolder) {
        if (isLaptop) {
          movePayload.name = unit.name ?? srcFolder.laptop_name ?? null;
          movePayload.category = unit.category ?? srcFolder.category ?? null;
          movePayload.brand = unit.brand ?? srcFolder.brand ?? null;
          movePayload.cpu = unit.cpu ?? srcFolder.cpu ?? null;
          movePayload.ram = unit.ram ?? srcFolder.ram ?? null;
          movePayload.storage = unit.storage ?? srcFolder.storage ?? null;
          movePayload.gpu = unit.gpu ?? srcFolder.gpu ?? null;
          movePayload.display = unit.display ?? srcFolder.display ?? null;
          movePayload.grade = unit.grade ?? srcFolder.grade ?? null;
        } else {
          movePayload.name = unit.name ?? srcFolder.name ?? null;
          movePayload.category = unit.category ?? srcFolder.category ?? null;
          movePayload.brand = unit.brand ?? srcFolder.brand ?? null;
          movePayload.spec = unit.spec ?? srcFolder.spec ?? null;
          movePayload.grade = unit.grade ?? srcFolder.grade ?? null;
        }
      }
    }

    const { error: moveErr } = await supabaseAdmin.from(unitTable)
      .update(movePayload).eq("id", unitId);
    if (moveErr) return NextResponse.json({ success: false, message: moveErr.message }, { status: 400 });

    // ─── Folder asal: cek sisa unit, kalau habis → RESET identitas (Edge 1 B)
    if (currentFolderId !== null) {
      const { count: sisaCount } = await supabaseAdmin
        .from(unitTable)
        .select("id", { count: "exact", head: true })
        .eq(fkCol, currentFolderId)
        .not("status", "in", `(${OUT_STATUSES.join(",")})`);

      if ((sisaCount ?? 0) === 0) {
        // Folder habis: RESET identitas detail jadi NULL (Opsi B)
        // Type + Kategori tetap, cuma identitas detail yang reset
        const resetData: Record<string, any> = isLaptop ? {
          laptop_name: null, brand: null, cpu: null, ram: null, storage: null,
          gpu: null, display: null, selling_price: null, grade: null,
          is_mixed_grade: false,
        } : {
          name: null, brand: null, spec: null,
          buy_price: null, sell_price: null, grade: null,
          is_mixed_grade: false,
        };
        await supabaseAdmin.from(folderTable).update(resetData).eq("id", currentFolderId);
      }
    }

    return NextResponse.json({
      success: true,
      message: target_folder_id === null
        ? "Unit dipindahkan ke etalase (SN Lepas)"
        : "Unit berhasil dipindahkan",
      new_folder_id: target_folder_id,
    });
  } catch (err) {
    console.error("[unit/move]", err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const POST = withAuth(postHandler, ALLOWED_ROLES);