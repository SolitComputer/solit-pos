// src/app/api/data-barang/unit/[unitId]/compatible-folders/route.ts
//
// GET — Return folder yang KOMPATIBEL dengan unit tertentu, buat dropdown
// "Pindahkan Unit → Folder Tujuan". 2 kategori hasil:
//   (a) empty_folders: folder yang identitas detail-nya NULL tapi category
//       match. Pindah ke sini → folder adopt identitas dari unit.
//   (b) matching_folders: folder dengan 5 FIELD PENGUNCI STRICT match.
//       Laptop: CATEGORY + BRAND + NAMA + CPU + RAM + STORAGE + DISPLAY +
//       HARGA JUAL + GRADE. GPU opsional (skip kalau unit kosong).
//       Aksesoris: CATEGORY + NAMA + BRAND + SPEC + HARGA JUAL + GRADE.
// Opsi A (strict match 2026-12-07) — konsisten dengan move/route.ts dan
// BULK Opsi D. Fix bug folder beda harga muncul sebagai "cocok".

import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { UserRole } from "@/lib/permissions";

const ALLOWED_ROLES: UserRole[] = ["ADMIN", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG"];

interface Props { params: Promise<{ unitId: string }>; }

async function getHandler(_req: NextRequest, props: Props, _user: AuthUser) {
  try {
    const { unitId } = await props.params;

    // Normalisasi nilai spek: "", "   ", null, undefined → null.
    // Dipakai biar query folder cocok NULL-aware (lihat fix di bawah).
    const normVal = (v: unknown): string | null => {
      const s = v == null ? "" : String(v).trim();
      return s === "" ? null : s;
    };

    // 1. Deteksi unit ini dari laptop_units atau accessory_units
    const { data: lapUnit, error: lapErr } = await supabaseAdmin
      .from("laptop_units")
      .select("id, laptop_id, device_type, category, grade, brand, cpu, ram, storage, gpu, display, selling_price, name")
      .eq("id", unitId)
      .maybeSingle();
    if (lapErr) console.error("[compatible-folders] laptop_units query error:", lapErr);

    const { data: accUnit } = !lapUnit ? await supabaseAdmin
      .from("accessory_units")
      .select("id, accessory_id, device_type, category, grade, brand, spec, sell_price, name")
      .eq("id", unitId)
      .maybeSingle() : { data: null };

    if (!lapUnit && !accUnit) {
      return NextResponse.json({ success: false, message: "Unit tidak ditemukan" }, { status: 404 });
    }

    const isLaptop = !!lapUnit;
    const unit = (lapUnit ?? accUnit)!;
    const currentFolderId = isLaptop ? (lapUnit!.laptop_id) : (accUnit!.accessory_id);

    // 2. Query folder dari tabel yang sesuai
    if (isLaptop) {
      // Folder kosong: category match + laptop_name NULL
      // FIX case-insensitive: folder lama bisa punya category "LAPTOP" (uppercase)
      // sementara unit.category "Laptop" (title). Pakai .ilike() biar aman.
      const { data: empty } = await supabaseAdmin
        .from("laptops")
        .select("id, device_type, category")
        .ilike("category", lapUnit!.category ?? "")
        .is("laptop_name", null)
        .is("archived_at", null);

      // STRICT MATCH (Opsi A, 2026-12-07): 5 field pengunci konsisten dengan
      // move/route.ts line 115-156 dan BULK Opsi D di AddUnitSnFirstModal.
      // Field pengunci: CATEGORY + BRAND + NAMA + CPU + RAM + STORAGE +
      // DISPLAY + HARGA JUAL + GRADE. GPU opsional (skip kalau unit kosong,
      // align dengan Patch E / Opsi B GPU opsional).
      // FIX 2026-12-07: brand/cpu/ram/storage/display dulu pakai `.eq(col, val ?? "")`.
      // Kalau unit value NULL (umumnya `display` kosong), query jadi `col = ''` yang
      // TIDAK match baris `col IS NULL` → semua folder ke-exclude → "tidak ada folder".
      // Sekarang NULL-aware. Harga TETAP strict (sesuai Opsi A).
      let matchQuery = supabaseAdmin
        .from("laptops")
        .select("id, device_type, category, laptop_name, brand, cpu, ram, storage, gpu, display, selling_price, grade")
        // Kategori NULL-tolerant: folder tanpa kategori (null) tetap dianggap cocok,
        // konsisten dgn move/route.ts yang skip cek kategori kalau folder null.
        .or(`category.ilike."${(lapUnit!.category ?? "").replace(/"/g, "")}",category.is.null`)
        .eq("laptop_name", lapUnit!.name) // nama folder non-kosong selalu terisi
        .eq("selling_price", lapUnit!.selling_price ?? 0) // harga strict (Opsi A)
        .is("archived_at", null);

      // Spek NULL-aware: kosong → .is(null), ada value → .eq(val).
      for (const col of ["brand", "cpu", "ram", "storage", "display"] as const) {
        const val = normVal(lapUnit![col]);
        matchQuery = val !== null ? matchQuery.eq(col, val) : matchQuery.is(col, null);
      }

      // GPU tetap opsional (skip kalau unit kosong) — sesuai Patch E Opsi B.
      if (lapUnit!.gpu && lapUnit!.gpu.trim() !== "") {
        matchQuery = matchQuery.eq("gpu", lapUnit!.gpu);
      }

      // Grade NULL-tolerant: unit grade "A" boleh masuk folder yang grade-nya
      // belum di-set (NULL) — konsisten dgn move/route.ts yg skip cek grade kalau
      // folder null. (Grade disimpan per-unit; folder sering NULL walau unitnya A.)
      if (lapUnit!.grade !== null) {
        matchQuery = matchQuery.or(`grade.eq.${lapUnit!.grade},grade.is.null`);
      } else {
        matchQuery = matchQuery.is("grade", null);
      }

      const { data: matching } = await matchQuery;

      return NextResponse.json({
        success: true,
        current_folder_id: currentFolderId,
        empty_folders: (empty ?? []).filter(f => f.id !== currentFolderId),
        matching_folders: (matching ?? []).filter(f => f.id !== currentFolderId),
      });
    }

    // Aksesoris
    const { data: empty } = await supabaseAdmin
      .from("accessories")
      .select("id, device_type, category")
      .ilike("category", accUnit!.category ?? "")
      .is("name", null)
      .is("archived_at", null);
    // STRICT MATCH (Opsi A, 2026-12-07): 5 field pengunci konsisten dengan
    // move/route.ts line 141-148 dan BULK Opsi D di AddUnitSnFirstModal.
    // Field pengunci aksesoris: CATEGORY + NAMA + BRAND + SPEC + HARGA JUAL + GRADE.
    let matchQuery = supabaseAdmin
      .from("accessories")
      .select("id, device_type, category, name, brand, spec, sell_price, grade")
      // Kategori NULL-tolerant (sama seperti laptop).
      .or(`category.ilike."${(accUnit!.category ?? "").replace(/"/g, "")}",category.is.null`)
      .eq("name", accUnit!.name)
      .eq("sell_price", accUnit!.sell_price ?? 0)
      .is("archived_at", null);

    // Brand & Spec NULL-aware (hindari `col = ''` yang gagal match baris NULL).
    for (const col of ["brand", "spec"] as const) {
      const val = normVal(accUnit![col]);
      matchQuery = val !== null ? matchQuery.eq(col, val) : matchQuery.is(col, null);
    }

    if (accUnit!.grade !== null) {
      matchQuery = matchQuery.or(`grade.eq.${accUnit!.grade},grade.is.null`);
    } else {
      matchQuery = matchQuery.is("grade", null);
    }

    const { data: matching } = await matchQuery;

    return NextResponse.json({
      success: true,
      current_folder_id: currentFolderId,
      empty_folders: (empty ?? []).filter(f => f.id !== currentFolderId),
      matching_folders: (matching ?? []).filter(f => f.id !== currentFolderId),
    });
  } catch (err) {
    console.error("[compatible-folders GET]", err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const GET = withAuth(getHandler, ALLOWED_ROLES);