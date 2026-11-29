import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { hasAnyRole, MARKETING_PLATFORM_MANAGE_ROLES } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function getUserRoles(user: AuthUser): string[] {
  const anyUser = user as any;
  return Array.isArray(anyUser?.roles) && anyUser.roles.length > 0
    ? anyUser.roles : [anyUser?.role].filter(Boolean);
}

async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  if (!hasAnyRole(getUserRoles(user), MARKETING_PLATFORM_MANAGE_ROLES)) {
    return NextResponse.json({ success: false, message: "Hanya Admin & Kepala Marketing" }, { status: 403 });
  }
  const body = await req.json();
  const brand_platform_id = String(body.brand_platform_id ?? "").trim();
  const names: string[] = Array.isArray(body.names)
    ? body.names.map((n: unknown) => String(n ?? "").trim()).filter(Boolean)
    : [];

  if (!brand_platform_id) {
    return NextResponse.json({ success: false, message: "Platform wajib dipilih" }, { status: 400 });
  }
  if (names.length === 0) {
    return NextResponse.json({ success: false, message: "Tidak ada nama akun" }, { status: 400 });
  }

  const { data: existing } = await supabaseAdmin
    .from("marketing_platform_accounts")
    .select("name")
    .eq("brand_platform_id", brand_platform_id)
    .is("deleted_at", null);

  const existingNames = new Set((existing ?? []).map((e) => e.name.toLowerCase()));
  const newNames = names.filter((n) => !existingNames.has(n.toLowerCase()));

  if (newNames.length === 0) {
    return NextResponse.json({ success: true, data: [], count: 0, message: "Semua akun sudah ada" }, { status: 200 });
  }

  const rows = newNames.map((name) => ({
    brand_platform_id,
    name,
    created_by: (user as any).id,
  }));

  const { data, error } = await supabaseAdmin
    .from("marketing_platform_accounts")
    .insert(rows)
    .select("id, name, brand_platform_id");

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
  return NextResponse.json({ success: true, data: data ?? [], count: (data ?? []).length }, { status: 201 });
}

export const POST = withAuth(postHandler);
