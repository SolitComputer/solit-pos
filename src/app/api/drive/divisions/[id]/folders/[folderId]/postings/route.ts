import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const folderId = String(params?.folderId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });

    const chain = await getFolderChain(folderId);
    if (chain.length === 0 || chain[0].division_id !== divisionId)
      return NextResponse.json({ success: false, message: "Folder tidak ada di divisi ini" }, { status: 404 });

    const body = await req.json();
    const group = String(body.group ?? "");
    const sent = !!body.sent;
    const kind = String(body.kind ?? "internal");
    if (!group)
      return NextResponse.json({ success: false, message: "Target wajib diisi" }, { status: 400 });

    const isAccountId = async (id: string) => {
      const { data: akun } = await supabaseAdmin
        .from("marketing_platform_accounts")
        .select("id").eq("id", id).maybeSingle();
      return !!akun;
    };

    if (kind === "internal") {
      const { data: grp } = await supabaseAdmin
        .from("drive_posting_groups")
        .select("id").eq("id", group).eq("division_id", divisionId).maybeSingle();
      if (!grp) return NextResponse.json({ success: false, message: "Grup tidak valid" }, { status: 400 });
    } else if (kind === "ecom" || kind === "fb" || kind === "rawat") {
      // ecom = akun Shopee/TOCO, fb/rawat = akun Facebook — semua akun marketing
      if (!(await isAccountId(group))) return NextResponse.json({ success: false, message: "Akun tidak valid" }, { status: 400 });
    } else if (kind === "sosmed") {
      // X & Web = item tetap; selain itu harus akun (Threads)
      if (!["x", "web"].includes(group) && !(await isAccountId(group)))
        return NextResponse.json({ success: false, message: "Target sosmed tidak valid" }, { status: 400 });
    } else {
      return NextResponse.json({ success: false, message: "Jenis posting tidak valid" }, { status: 400 });
    }

    if (sent) {
      const name = (user as any).name ?? (user as any).full_name ?? (user as any).nama ?? (user as any).email ?? "Admin";
      const { error } = await supabaseAdmin
        .from("drive_internal_postings")
        .upsert(
          { folder_id: folderId, group_key: group, kind, posted_by: user.id, posted_by_name: name, posted_at: new Date().toISOString() },
          { onConflict: "folder_id,group_key" }
        );
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabaseAdmin
        .from("drive_internal_postings")
        .delete().eq("folder_id", folderId).eq("group_key", group).eq("kind", kind);
      if (error) throw new Error(error.message);
    }
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("POST division postings error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const POST = withAuth(postHandler);