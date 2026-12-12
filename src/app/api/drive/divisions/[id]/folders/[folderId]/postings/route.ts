import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";
import { publishCampaignToCatalog, unpublishCampaignFromCatalog } from "@/lib/catalogSync";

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

    // ── Sinkron ke Laporan Awareness (FB / Ecom / Sosmed yang pakai akun marketing) ──
    // X & Web di Sosmed belum punya akun di Awareness → di-skip.
    try {
      const isAwarenessKind = kind === "fb" || kind === "ecom" || kind === "sosmed";
      // Akun Awareness: FB/Ecom/Threads pakai id akun langsung (= group).
      // "web" → cari akun di platform "web" (mis. solit03). "x" → tidak dicatat.
      let awAccountId: string | null = null;
      if (group === "web") {
        const { data: accs } = await supabaseAdmin
          .from("marketing_platform_accounts")
          .select("id, platform:brand_platform_id ( name )")
          .is("deleted_at", null);
        const webAcc = (accs ?? []).find(
          (a: any) => String(a.platform?.name ?? "").toLowerCase() === "web"
        );
        awAccountId = webAcc?.id ?? null;
      } else if (group !== "x") {
        awAccountId = group;
      }
      const usesAccount = isAwarenessKind && !!awAccountId;

      if (usesAccount && sent) {
        // cek biar nggak dobel (biarkan jangkauan yang mungkin sudah diisi)
        const { data: existing } = await supabaseAdmin
          .from("marketing_awareness_reports")
          .select("id")
          .eq("source", "drive")
          .eq("src_folder_id", folderId)
          .eq("src_kind", kind)
          .eq("account_id", awAccountId)
          .is("deleted_at", null)
          .limit(1);

        if (!existing || existing.length === 0) {
          // Tanggal Awareness = tanggal posting beneran (WIB hari ini), bukan tanggal folder Drive
          const awTanggal = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

          // MERK: cari folder MANA PUN di rantai (campaign/channel) yang punya barang ter-link
          let awMerk: string | null = null;
          const chainIds = chain.map((c: any) => c.id);
          if (chainIds.length > 0) {
            const { data: chainFolders } = await supabaseAdmin
              .from("drive_folders")
              .select("id, linked_laptop_id, linked_laptop_label")
              .in("id", chainIds);
            const linked = (chainFolders ?? []).find(
              (f: any) => f.linked_laptop_id || f.linked_laptop_label
            );
            if (linked?.linked_laptop_id) {
              const { data: lap } = await supabaseAdmin
                .from("laptops")
                .select("brand")
                .eq("id", linked.linked_laptop_id)
                .maybeSingle();
              awMerk = lap?.brand ? String(lap.brand) : null;
            }
            // fallback: parse dari label "Nama · Merk · CPU · RAM · Storage"
            if (!awMerk && linked?.linked_laptop_label) {
              const parts = String(linked.linked_laptop_label)
                .split("·").map((s: string) => s.trim()).filter(Boolean);
              if (parts.length >= 2) awMerk = parts[1] || null;
            }
          }

          await supabaseAdmin.from("marketing_awareness_reports").insert({
            account_id: awAccountId,
            jangkauan: 0,
            foto_bukti_url: null,
            tanggal: awTanggal,
            merk: awMerk,
            source: "drive",
            src_folder_id: folderId,
            src_kind: kind,
            created_by: user.id,
          });
        }
      } else if (usesAccount && !sent) {
        // batal posting → hapus baris Awareness hasil auto dari sumber yang sama
        await supabaseAdmin.from("marketing_awareness_reports")
          .delete()
          .eq("source", "drive")
          .eq("src_folder_id", folderId)
          .eq("src_kind", kind)
          .eq("account_id", awAccountId);
      }
    } catch (awErr) {
      console.error("Sync awareness dari drive posting gagal:", awErr);
      // posting tetap sukses walau sync awareness gagal
    }

    // ── Sinkron ke Katalog solit03 (tujuan "Web" di Posting Sosmed) ──
    // Folder campaign = root (parent_id null). chain[0] bisa folder anak
    // (misal "Mentahan Bahan Posting"), jadi cari root-nya dulu biar
    // linked_laptop_id & catalog_categories kebaca.
    const campaignRoot =
      chain.find((f: any) => f.parent_id == null) ?? chain[chain.length - 1];
    console.log("[katalog] cek trigger:", { kind, group, sent, campaignId: campaignRoot?.id });
    try {
      if (kind === "sosmed" && group === "web" && campaignRoot?.id) {
        console.log("[katalog] >>> jalankan", sent ? "PUBLISH" : "UNPUBLISH", campaignRoot.id);
        if (sent) await publishCampaignToCatalog(String(campaignRoot.id));
        else await unpublishCampaignFromCatalog(String(campaignRoot.id));
      }
    } catch (katErr) { console.error("[katalog] Sync katalog GAGAL:", katErr); }

    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("POST division postings error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const POST = withAuth(postHandler);