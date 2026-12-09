import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { hasAnyRole, DATA_ANALYST_VIEW_ROLES } from "@/lib/permissions";
import { BRAND_META, platformLabel } from "@/lib/ccReports";

export const dynamic = "force-dynamic";

function getUserRoles(user: AuthUser): string[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyUser = user as any;
  return Array.isArray(anyUser?.roles) && anyUser.roles.length > 0
    ? anyUser.roles
    : [anyUser?.role].filter(Boolean);
}

type BreakdownRow = {
  merk?: string | null;
  brand: string;
  platform: string;
  account: string;
  total: number;
  source?: string;
  content_type?: string;
  likes?: number;
  comments?: number;
  reposts?: number;
  shares?: number;
  saves?: number;
  views?: number;
};

async function awarenessBreakdown(from: string | null, to: string | null): Promise<{ total: number; breakdown: BreakdownRow[] }> {
  let query = supabaseAdmin
    .from("marketing_awareness_reports")
       .select(`jangkauan, merk, account:account_id ( id, name, platform:brand_platform_id ( id, name, brand:brand_id ( id, name ) ) )`)
    .is("deleted_at", null);
  if (from) query = query.gte("tanggal", from);
  if (to) query = query.lte("tanggal", to);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as Record<string, unknown>[];
  const byAccount = new Map<string, BreakdownRow>();
  for (const r of rows) {
    const acc = r.account as Record<string, unknown> | null;
    const plat = acc?.platform as Record<string, unknown> | null;
    const br = plat?.brand as Record<string, unknown> | null;
       if (!br) continue;
    const merk = (r.merk as string | null) ?? null;
    const key = `${merk ?? ""}|${br.name}|${plat!.name}|${acc!.name}`;
    const existing = byAccount.get(key) ?? { merk, brand: br.name as string, platform: plat!.name as string, account: acc!.name as string, total: 0, source: "marketing" };
    existing.total += Number(r.jangkauan ?? 0);
    byAccount.set(key, existing);
  }

  let ccQuery = supabaseAdmin
    .from("cc_postings")
       .select("views, likes, comments, reposts, shares, saves, platform, posted_at, report:report_id ( brand, title, content_type, posting_merk )");
  if (from) ccQuery = ccQuery.gte("posted_at", from + "T00:00:00Z");
  if (to) ccQuery = ccQuery.lte("posted_at", to + "T23:59:59Z");
  const { data: ccData, error: ccErr } = await ccQuery;
  const ccRows = ccErr ? [] : ((ccData ?? []) as Record<string, unknown>[]);
  const ccByAcc = new Map<string, BreakdownRow>();
  for (const r of ccRows) {
    const rep = r.report as Record<string, unknown> | null;
    if (!rep?.brand) continue;
    const v = Number(r.views ?? 0);
    if (!v) continue;
    const brandLabel = (BRAND_META as Record<string, { label: string }>)[rep.brand as string]?.label ?? (rep.brand as string);
    const platName = platformLabel(r.platform as string);
    const account = (rep.title as string) || "(tanpa judul)";
    const contentType = (rep.content_type as string) || "Lainnya";
      const merk = (rep.posting_merk as string | null) ?? null;
    const key = `${merk ?? ""}|${brandLabel}|${platName}|${account}`;
    const num = (val: unknown) => Number(val) || 0;
    const existing = ccByAcc.get(key) ?? { merk, brand: brandLabel, platform: platName, account, total: 0, source: "konten", content_type: contentType, views: 0, likes: 0, comments: 0, reposts: 0, shares: 0, saves: 0 };
    existing.total += v;
    existing.views = (existing.views ?? 0) + v;
    existing.likes = (existing.likes ?? 0) + num(r.likes);
    existing.comments = (existing.comments ?? 0) + num(r.comments);
    existing.reposts = (existing.reposts ?? 0) + num(r.reposts);
    existing.shares = (existing.shares ?? 0) + num(r.shares);
    existing.saves = (existing.saves ?? 0) + num(r.saves);
    ccByAcc.set(key, existing);
  }

  const all = [...Array.from(byAccount.values()), ...Array.from(ccByAcc.values())];
  const total = all.reduce((s, r) => s + r.total, 0);
  return { total, breakdown: all };
}

async function interestBreakdown(from: string | null, to: string | null): Promise<{ total: number; breakdown: BreakdownRow[] }> {
  let ccQuery = supabaseAdmin
    .from("cc_postings")
    .select("views, likes, comments, reposts, shares, saves, platform, posted_at, report:report_id ( brand, title, content_type, posting_merk )");
  if (from) ccQuery = ccQuery.gte("posted_at", from + "T00:00:00Z");
  if (to) ccQuery = ccQuery.lte("posted_at", to + "T23:59:59Z");
  const { data, error } = await ccQuery;
  const rows = error ? [] : ((data ?? []) as Record<string, unknown>[]);

  const byAccount = new Map<string, BreakdownRow>();
  for (const r of rows) {
    const rep = r.report as Record<string, unknown> | null;
    if (!rep?.brand) continue;
    const num = (v: unknown) => Number(v) || 0;
    const engagement = num(r.likes) + num(r.comments) + num(r.reposts) + num(r.shares) + num(r.saves);
    if (!engagement) continue;
    const brandLabel = (BRAND_META as Record<string, { label: string }>)[rep.brand as string]?.label ?? (rep.brand as string);
    const platName = platformLabel(r.platform as string);
    const account = (rep.title as string) || "(tanpa judul)";
    const contentType = (rep.content_type as string) || "Lainnya";
        const merk = (rep.posting_merk as string | null) ?? null;
    const key = `${merk ?? ""}|${brandLabel}|${platName}|${account}`;
    const existing = byAccount.get(key) ?? { merk, brand: brandLabel, platform: platName, account, total: 0, source: "konten", content_type: contentType, views: 0, likes: 0, comments: 0, reposts: 0, shares: 0, saves: 0 };
    existing.total += engagement;
    existing.views = (existing.views ?? 0) + num(r.views);
    existing.likes = (existing.likes ?? 0) + num(r.likes);
    existing.comments = (existing.comments ?? 0) + num(r.comments);
    existing.reposts = (existing.reposts ?? 0) + num(r.reposts);
    existing.shares = (existing.shares ?? 0) + num(r.shares);
    existing.saves = (existing.saves ?? 0) + num(r.saves);
    byAccount.set(key, existing);
  }

  const all = Array.from(byAccount.values());
  const total = all.reduce((s, r) => s + r.total, 0);
  return { total, breakdown: all };
}

async function decisionBreakdown(from: string | null, to: string | null): Promise<{ total: number; breakdown: BreakdownRow[] }> {
  let query = supabaseAdmin
    .from("sales_online_reports")
    .select("channel, filled_by_name")
    .is("deleted_at", null)
    .eq("audited", true);
  if (from) query = query.gte("created_at", from + "T00:00:00Z");
  if (to) query = query.lte("created_at", to + "T23:59:59Z");
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as Record<string, unknown>[];
  const byKey = new Map<string, BreakdownRow>();
  for (const r of rows) {
    const channel = (r.channel as string) || "Lainnya";
    const sales = (r.filled_by_name as string) || "Unknown";
    const key = `${channel}|${sales}`;
    const existing = byKey.get(key) ?? { brand: channel, platform: sales, account: sales, total: 0 };
    existing.total += 1;
    byKey.set(key, existing);
  }

  const all = Array.from(byKey.values());
  const total = all.reduce((s, r) => s + r.total, 0);
  return { total, breakdown: all };
}

async function actionBreakdown(from: string | null, to: string | null): Promise<{ total: number; breakdown: BreakdownRow[] }> {
  let query = supabaseAdmin
    .from("transactions")
    .select("source_platform, sales_name, customer_name");
  if (from) query = query.gte("created_at", from + "T00:00:00Z");
  if (to) query = query.lte("created_at", to + "T23:59:59Z");
  const { data, error } = await query;
  const rows = error ? [] : ((data ?? []) as Record<string, unknown>[]);

  const byKey = new Map<string, BreakdownRow>();
  for (const r of rows) {
    const platform = (r.source_platform as string) || "Offline";
    const sales = (r.sales_name as string) || "Unknown";
    const key = `${platform}|${sales}`;
    const existing = byKey.get(key) ?? { brand: platform, platform: sales, account: sales, total: 0 };
    existing.total += 1;
    byKey.set(key, existing);
  }

  const all = Array.from(byKey.values());
  const total = all.reduce((s, r) => s + r.total, 0);
  return { total, breakdown: all };
}

async function getHandler(req: NextRequest, _ctx: unknown, user: AuthUser) {
  if (!hasAnyRole(getUserRoles(user), DATA_ANALYST_VIEW_ROLES)) {
    return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const stage = searchParams.get("stage") ?? "awareness";
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  try {
    let result: { total: number; breakdown: BreakdownRow[] };
    switch (stage) {
      case "awareness": result = await awarenessBreakdown(from, to); break;
      case "interest":  result = await interestBreakdown(from, to);  break;
      case "decision":  result = await decisionBreakdown(from, to);  break;
      case "action":    result = await actionBreakdown(from, to);    break;
      default:
        return NextResponse.json({ success: false, message: "Stage tidak valid" }, { status: 400 });
    }
    return NextResponse.json({ success: true, data: result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Gagal memuat breakdown";
    console.error(`GET /api/data-analyst/funnel-breakdown?stage=${stage} error:`, err);
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
