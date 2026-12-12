  // src/app/api/cc-reports/[id]/postings/[postingId]/route.ts
  import { supabaseAdmin } from "@/services/supabaseAdmin";
  import { NextRequest, NextResponse } from "next/server";
  import { parsePostUrl } from "@/lib/ccMetrics";
  import { buildPostingPatch, syncPosting } from "@/lib/ccSync";   // ← ganti import

  export const dynamic = "force-dynamic";

  const FIELDS = ["platform", "post_url", "posted_at", "views", "likes", "comments", "reposts", "shares", "saves", "auto_sync", "is_ads"] as const;
  const METRIC_FIELDS = new Set(["views", "likes", "comments", "reposts", "shares", "saves"]);
  const BOOLEAN_FIELDS = new Set(["is_ads"]);

  export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ id: string; postingId: string }> }
  ) {
    const { id, postingId } = await params;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Body tidak valid" }, { status: 400 });
    }

    const patch: Record<string, any> = {};
    for (const k of FIELDS) {
      if (k in body) {
        if (METRIC_FIELDS.has(k)) {
          const v = body[k];
          if (v === "" || v === null || v === undefined) patch[k] = null; // kosong ≠ 0
          else {
            const num = Number(v);
            patch[k] = Number.isFinite(num) ? num : null;
          }
        } else if (BOOLEAN_FIELDS.has(k)) {
          patch[k] = body[k] === true; // ⬅️ is_ads: boolean strict, cegah null di kolom NOT NULL
        } else {
          patch[k] = body[k] === "" ? null : body[k];
        }
      }
    }

    let syncMessage: string | null = null;
    let synced = false;

  if ("post_url" in patch) {
      const url: string | null = patch.post_url;
      const parsed = url ? parsePostUrl(url) : null;

      patch.external_id = parsed?.externalId ?? null;
      if (parsed && !("platform" in body)) patch.platform = parsed.platform;

        if (url) {
        // brand konten → gate auto-sync IG/TikTok per-brand (ambil dari DB, bukan dari client)
        const { data: rep } = await supabaseAdmin
          .from("cc_reports")
          .select("brand")
          .eq("id", id)
          .maybeSingle();

        const out = await syncPosting(url, { force: true, mediaId: null, brand: rep?.brand });
        Object.assign(patch, buildPostingPatch(out, { external_id: patch.external_id }));
        synced = out.status === "OK";
        if (out.status !== "OK") syncMessage = out.error;
      } else {
        patch.sync_status = "PENDING";
        patch.sync_error = null;
        patch.last_synced_at = null;
        patch.provider_media_id = null;
      }
    }

    const { data, error } = await supabaseAdmin
      .from("cc_postings")
      .update(patch)
      .eq("id", postingId)
      .eq("report_id", id)
      .select("*")
      .single();

    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

    return NextResponse.json({ success: true, posting: data, synced, message: syncMessage });
  }

  export async function DELETE(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string; postingId: string }> }
  ) {
    const { id, postingId } = await params;

    const { error } = await supabaseAdmin
      .from("cc_postings")
      .delete()
      .eq("id", postingId)
      .eq("report_id", id);

    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }