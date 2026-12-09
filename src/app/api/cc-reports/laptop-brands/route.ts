// src/app/api/cc-reports/laptop-brands/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";

export const dynamic = "force-dynamic";

// Samakan dengan isLaptopCategoryType di UnifiedBarangContent:
// kategori dianggap "laptop family" kalau type LAPTOP/PC, atau namanya "PC".
function isLaptopCat(type?: string | null, name?: string | null): boolean {
  const t = (type ?? "").trim().toUpperCase();
  if (t === "LAPTOP" || t === "PC") return true;
  return (name ?? "").trim().toUpperCase() === "PC";
}

// GET /api/cc-reports/laptop-brands
export async function GET() {
  // 1) Daftar kategori bertipe Laptop/PC → buat nyaring biar proyektor/mouse/dsb
  //    yang nyasar di tabel `laptops` TIDAK ikut jadi "merk".
  const laptopCatIds = new Set<string>();
  const laptopCatNames = new Set<string>(); // UPPERCASE
  const { data: cats } = await supabaseAdmin
    .from("laptop_categories")
    .select("id, name, type");
  for (const c of (cats ?? []) as { id: string; name: string | null; type: string | null }[]) {
    if (isLaptopCat(c.type, c.name)) {
      laptopCatIds.add(c.id);
      if (c.name) laptopCatNames.add(c.name.trim().toUpperCase());
    }
  }
  // Fallback aman: kalau tabel kategori nggak ada kolom `type` / kosong, JANGAN
  // over-filter — balik ke perilaku lama (ambil semua) biar laptop asli nggak kebuang.
  const canFilter = laptopCatIds.size > 0 || laptopCatNames.size > 0;

  // 2) Ambil brand + kategori tiap laptop.
  const { data, error } = await supabaseAdmin
    .from("laptops")
    .select("brand, category_id, category");

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as {
    brand: string | null;
    category_id: string | null;
    category: string | null;
  }[];

  // key UPPERCASE → Map<varianAsli, jumlah kemunculan>
  const groups = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const raw = (row.brand ?? "").trim();
    if (!raw) continue;

    if (canFilter) {
      // Prioritas FK category_id; fallback ke text `category` (laptop lama).
      const inLaptop = row.category_id
        ? laptopCatIds.has(row.category_id)
        : laptopCatNames.has((row.category ?? "").trim().toUpperCase());
      if (!inLaptop) continue; // kategori bukan laptop/PC → skip
    }

    const key = raw.toUpperCase();
    const variants = groups.get(key) ?? new Map<string, number>();
    variants.set(raw, (variants.get(raw) ?? 0) + 1);
    groups.set(key, variants);
  }

  const brands = Array.from(groups.values())
    .map((variants) => {
      let best = "";
      let bestCount = -1;
      for (const [label, count] of variants) {
        if (count > bestCount || (count === bestCount && label.localeCompare(best, "id-ID") < 0)) {
          best = label;
          bestCount = count;
        }
      }
      return best;
    })
    .sort((a, b) => a.localeCompare(b, "id-ID"));

  return NextResponse.json({ success: true, brands });
}