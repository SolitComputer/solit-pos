import { supabaseAdmin } from "@/services/supabaseAdmin";
import { NextRequest, NextResponse } from "next/server";
import { parsePostUrl } from "@/lib/ccMetrics";
import { syncPosting } from "@/lib/ccSync";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const { data, error } = await supabaseAdmin
    .from("cc_postings")
    .select("*")
    .eq("report_id", id)
    .order("posted_at", { ascending: false });

  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, postings: data ?? [] });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Body tidak valid" }, { status: 400 });
  }

  const postUrl =
    typeof body?.post_url === "string" ? body.post_url.trim() || null : null;

  const parsed = postUrl ? parsePostUrl(postUrl) : null;
  const platform = String(body?.platform ?? parsed?.platform ?? "").trim();

  if (!platform) {
    return NextResponse.json({ success: false, error: "Platform wajib dipilih" }, { status: 400 });
  }

  // brand konten → gate auto-sync IG/TikTok per-brand (ambil dari DB, bukan dari client, biar tidak bisa di-spoof)
  const { data: rep } = await supabaseAdmin
    .from("cc_reports")
    .select("brand, brands")
    .eq("id", id)
    .maybeSingle();

  // toko tujuan posting ini: wajib salah satu toko milik konten. fallback ke toko utama.
  const allowedBrands: string[] = [
    ...(((rep?.brands as string[] | null) ?? [])),
    ...(rep?.brand ? [rep.brand as string] : []),
  ];
  const reqBrand = typeof body?.brand === "string" ? body.brand : null;
  const postingBrand =
    reqBrand && allowedBrands.includes(reqBrand) ? reqBrand : (rep?.brand ?? null);

  const out = postUrl ? await syncPosting(postUrl, { force: true, brand: rep?.brand }) : null;
  const gotMetrics = out?.status === "OK" || out?.status === "PARTIAL";
  // null = belum diisi (beda dari 0). Angka 0 eksplisit tetap tersimpan 0.
  const manual = (v: unknown): number | null => {
    if (v === "" || v === null || v === undefined) return null;
    const num = Number(v);
    return Number.isFinite(num) ? num : null;
  };

  const currentUser = await getCurrentUser();

  const { data, error } = await supabaseAdmin
    .from("cc_postings")
    .insert({
      report_id: id,
      brand: postingBrand,
      platform,
      is_ads: body?.is_ads === true, // ⬅️ true hanya kalau klien kirim true (Facebook Ads)
      post_url: postUrl,
      posted_at: body?.posted_at || null,
      external_id: out?.externalId ?? parsed?.externalId ?? null,
      provider_media_id: out?.providerMediaId ?? null,
      views: gotMetrics && out!.views !== null ? out!.views : manual(body?.views),
      likes: gotMetrics && out!.likes !== null ? out!.likes : manual(body?.likes),
      comments: gotMetrics && out!.comments !== null ? out!.comments : manual(body?.comments),
      reposts: manual(body?.reposts),
      shares: manual(body?.shares),
      saves: manual(body?.saves),
      sync_status: out?.status ?? "PENDING",
      sync_error: out?.error ?? null,
      last_synced_at: out ? new Date().toISOString() : null,
      created_by: currentUser?.id ?? null,
      created_by_name: currentUser?.name ?? null,
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  return NextResponse.json(
    {
      success: true,
      posting: data,
      synced: out?.status === "OK",
      message: out?.error ?? null,
    },
    { status: 201 }
  );
}