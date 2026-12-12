import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";
import { DRIVE_DIVISION_CHANNELS } from "@/lib/drive";

export const dynamic = "force-dynamic";

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh membuat folder di divisi ini" }, { status: 403 });

    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const parentId = body.parentId ? String(body.parentId) : null;
    // Link barang HANYA buat folder utama (parent null); nested/channel diabaikan.
    const linkedLaptopId = !parentId && body.linkedLaptopId ? String(body.linkedLaptopId) : null;
    const linkedLaptopLabel = !parentId && body.linkedLaptopLabel ? String(body.linkedLaptopLabel) : null;
    // Tanggal kerja HANYA utk folder utama/campaign (parent null) — dipakai Drive Marketing buat pisah per tanggal.
    const workDate = !parentId && body.workDate ? String(body.workDate) : null;
    // Kategori Katalog solit03 — HANYA folder utama (campaign), slug harus valid.
    const VALID_CAT_SLUGS = ["design", "gaming", "Kantor", "kuliah", "pelajar", "premium"];
    const categories = (!parentId && Array.isArray(body.categories))
      ? (body.categories as unknown[]).map(String).filter((s) => VALID_CAT_SLUGS.includes(s))
      : [];
    if (!name) return NextResponse.json({ success: false, message: "Nama folder wajib" }, { status: 400 });

    if (parentId) {
      const chain = await getFolderChain(parentId);
      if (chain.length === 0 || chain[0].division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Folder induk tidak valid" }, { status: 400 });
    }

    const { data: created, error } = await supabaseAdmin
      .from("drive_folders")
      .insert({ owner_id: user.id, created_by: user.id, division_id: divisionId, parent_id: parentId, name, is_public: false, linked_laptop_id: linkedLaptopId, linked_laptop_label: linkedLaptopLabel, work_date: workDate, catalog_categories: categories })
      .select("id, name")
      .single();
    if (error) {
      if ((error as any).code === "23505")
        return NextResponse.json({ success: false, message: "Nama folder sudah ada di sini" }, { status: 409 });
      throw new Error(error.message);
    }

    // Auto-folder channel (point 3). Di-insert LANGSUNG → tidak beranak lagi (no recursion).
    const channelRows = DRIVE_DIVISION_CHANNELS.map((ch) => ({
      owner_id: user.id, created_by: user.id, division_id: divisionId,
      parent_id: created.id, name: ch, is_public: false,
    }));
    const { error: chErr } = await supabaseAdmin.from("drive_folders").insert(channelRows);
    if (chErr) console.error("auto-channel error:", chErr.message); // tidak membatalkan folder induk

    return NextResponse.json({ success: true, folder: created });
  } catch (e: any) {
    console.error("POST division folders error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal membuat folder" }, { status: 500 });
  }
}

export const POST = withAuth(postHandler);