import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

const VALID_POSES = ["wave", "point", "cheer", "idea", "warning"] as const;
const VALID_PAGE_KEYS = ["marketing", "foto-produk", "foto-produk-detail", "foto-produk-channel"] as const;

function isValidPose(v: unknown): v is typeof VALID_POSES[number] {
  return typeof v === "string" && (VALID_POSES as readonly string[]).includes(v);
}

function clampText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t.slice(0, 100) : null;
}

async function getHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const pageKey = req.nextUrl.searchParams.get("pageKey") || "foto-produk";
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    const { data } = await supabaseAdmin
      .from("drive_mascot_settings")
      .select("default_pose, text_wave, text_point, text_cheer, text_idea, text_warning")
      .eq("division_id", divisionId)
      .eq("page_key", pageKey)
      .maybeSingle();

    if (!data) {
      return NextResponse.json({
        success: true,
        settings: { defaultPose: "wave", texts: { wave: null, point: null, cheer: null, idea: null, warning: null } },
      });
    }

    return NextResponse.json({
      success: true,
      settings: {
        defaultPose: data.default_pose,
        texts: {
          wave: data.text_wave,
          point: data.text_point,
          cheer: data.text_cheer,
          idea: data.text_idea,
          warning: data.text_warning,
        },
      },
    });
  } catch (e: any) {
    console.error("GET mascot-settings error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya Kepala Marketing / Admin yang bisa mengubah" }, { status: 403 });

    const body = await req.json();

    const pageKey = body.pageKey || "foto-produk";
    if (!(VALID_PAGE_KEYS as readonly string[]).includes(pageKey)) {
      return NextResponse.json({ success: false, message: "pageKey tidak valid" }, { status: 400 });
    }

    const defaultPose = body.defaultPose;
    if (!isValidPose(defaultPose)) {
      return NextResponse.json({ success: false, message: "Pose tidak valid, harus: wave/point/cheer/idea/warning" }, { status: 400 });
    }

    const row = {
      division_id: divisionId,
      page_key: pageKey,
      default_pose: defaultPose,
      text_wave: clampText(body.textWave),
      text_point: clampText(body.textPoint),
      text_cheer: clampText(body.textCheer),
      text_idea: clampText(body.textIdea),
      text_warning: clampText(body.textWarning),
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabaseAdmin
      .from("drive_mascot_settings")
      .upsert(row, { onConflict: "division_id,page_key" });

    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PATCH mascot-settings error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menyimpan" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
