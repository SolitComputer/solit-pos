import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";
import { DRIVE_BUCKET } from "@/lib/drive";

export const dynamic = "force-dynamic";

interface FileRow {
  id: string;
  division_id: string | null;
  name: string;
  storage_path: string | null;
  kind: string;
  approval_status: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
}

async function loadFile(divisionId: string, fileId: string): Promise<FileRow | null> {
  const res = await supabaseAdmin
    .from("drive_files")
    .select("id, division_id, name, storage_path, kind, approval_status, approved_by_name, approved_at")
    .eq("id", fileId).is("deleted_at", null).maybeSingle();
  const f = res.data as FileRow | null;
  if (!f || f.division_id !== divisionId) return null;
  return f;
}

async function getHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const fileId = String(params?.fileId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });
    const f = await loadFile(divisionId, fileId);
    if (!f) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });
    if (f.kind === "note" || !f.storage_path)
      return NextResponse.json({ success: false, message: "Ini catatan, bukan file" }, { status: 400 });
    // ?download=1 → header "attachment" → langsung masuk ke device
    const wantDownload = req.nextUrl.searchParams.get("download") === "1";
    // ?preview=1 → link berlaku 1 jam (video panjang)
    const wantPreview = req.nextUrl.searchParams.get("preview") === "1";
    const { data, error } = await supabaseAdmin.storage
      .from(DRIVE_BUCKET)
      .createSignedUrl(f.storage_path, wantPreview ? 3600 : 600, wantDownload ? { download: f.name } : undefined);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, url: data.signedUrl });
  } catch (e: any) {
    console.error("GET division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const fileId = String(params?.fileId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });
    const f = await loadFile(divisionId, fileId);
    if (!f) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });

    const body = await req.json();

    // --- Aksi ACC / batal ACC (approval) — khusus Kepala Marketing + Admin ---
    if (typeof body.approve === "boolean") {
      if (!acc.canManage)
        return NextResponse.json({ success: false, message: "Hanya Kepala Marketing / Admin yang bisa ACC" }, { status: 403 });
      if (f.kind !== "file")
        return NextResponse.json({ success: false, message: "Hanya file yang bisa di-ACC" }, { status: 400 });

      const approverName =
        (user as any).name ?? (user as any).full_name ?? (user as any).nama ?? (user as any).email ?? "Admin";

      const approvalPatch = body.approve
        ? {
            approval_status: "approved",
            approved_by: user.id,
            approved_by_name: approverName,
            approved_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }
        : {
            approval_status: "pending",
            approved_by: null,
            approved_by_name: null,
            approved_at: null,
            updated_at: new Date().toISOString(),
          };

      const { error: accErr } = await supabaseAdmin.from("drive_files").update(approvalPatch).eq("id", fileId);
      if (accErr) throw new Error(accErr.message);
      return NextResponse.json({
        success: true,
        approval_status: approvalPatch.approval_status,
        approved_by_name: approvalPatch.approved_by_name,
        approved_at: approvalPatch.approved_at,
      });
    }

    // --- Rename / edit catatan (logic lama, TIDAK diubah) ---
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
    if (f.kind === "note" && typeof body.content === "string") {
      patch.content = body.content;
      patch.size_bytes = Buffer.byteLength(body.content, "utf8");
    }
    const { error } = await supabaseAdmin.from("drive_files").update(patch).eq("id", fileId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PATCH division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const fileId = String(params?.fileId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh menghapus" }, { status: 403 });
    const f = await loadFile(divisionId, fileId);
    if (!f) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });

    if (f.storage_path) {
      const { error: sErr } = await supabaseAdmin.storage.from(DRIVE_BUCKET).remove([f.storage_path]);
      if (sErr) console.error("storage remove error:", sErr.message);
    }
    const { error } = await supabaseAdmin.from("drive_files").delete().eq("id", fileId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("DELETE division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menghapus" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
export const DELETE = withAuth(deleteHandler);