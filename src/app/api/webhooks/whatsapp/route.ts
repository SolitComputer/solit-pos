import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { findOrCreateConversation, saveIncomingMessage, saveOutgoingMessage, refreshCustomerName, updateMessageDeliveryStatus } from "@/lib/leadsChat";
import { sendMessage } from "@/lib/fonnte";
import { balasOtomatisAI } from "@/lib/leads-ai/reply";

// PUBLIC (lihat edit middleware.ts di bawah) karena yang manggil server Fonnte,
// bukan browser user Solit POS — gak ada cookie token JWT. Keamanan dijaga pakai
// secret key di query string yang kita set sendiri saat register webhook URL.

// ✅ SECURITY FIX (webhook forgery): dulu secret dibandingkan pakai `!==`
// biasa — perbandingan string non-constant-time berhenti di karakter
// pertama yang beda, jadi secara teori bisa dipakai menebak secret
// karakter-per-karakter lewat selisih waktu respons (timing attack).
// Dibandingkan pakai timingSafeEqual yang waktunya konstan.
function isValidWebhookKey(provided: string | null): boolean {
  const expected = process.env.FONNTE_WEBHOOK_SECRET;
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (!isValidWebhookKey(key)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, message: "Invalid body" }, { status: 400 });
  }

  if (!body?.sender && (body?.id || body?.stateid)) {
    console.log("[webhook/whatsapp] status update:", body);
    const raw = body.state || body.status;
    if (body.id && raw) await updateMessageDeliveryStatus({ fonnteMessageId: String(body.id), raw: String(raw) });
    return NextResponse.json({ success: true });
  }

  // 🆕 Log MENTAH setiap pesan masuk (bukan cuma status update) — kalau nanti
  // ada laporan "balasan gak kedetect" lagi, cek log ini dulu: kalau baris ini
  // SAMA SEKALI gak muncul pas customer bales, artinya Fonnte gak manggil webhook
  // kita sama sekali (masalah di sisi Fonnte/koneksi device, bukan kode kita).
  console.log("[webhook/whatsapp] incoming payload:", body);

  const { device, sender, message, name, url, filename, member } = body ?? {};
  if (!device || !sender) {
    return NextResponse.json({ success: false, message: "Payload tidak lengkap" }, { status: 400 });
  }

  const { data: account } = await supabaseAdmin
    .from("whatsapp_accounts")
    .select("id, fonnte_device_token")
    .eq("phone_number", String(device).replace(/\D/g, ""))
    .maybeSingle();

  if (!account) {
    console.warn(`[webhook/whatsapp] device tidak dikenal: ${device}`);
    return NextResponse.json({ success: true }); // tetap 200 biar Fonnte gak retry terus
  }

  // 🆕 Pesan grup: Fonnte kirim field "member" (nomor pengirim asli di dalam grup),
  // sementara "sender" jadi ID grupnya sendiri. Pesan personal biasa gak punya "member".
  const isGroup = Boolean(member);

  const conversation = await findOrCreateConversation({
    whatsappAccountId: account.id,
    customerNumberRaw: sender,
    customerName: isGroup ? null : (name ?? null), // nama grup gak dikasih Fonnte di sini, biarin default
    isGroup,
  });
  if (!isGroup) await refreshCustomerName(conversation.id, name);

  await saveIncomingMessage({
    conversationId: conversation.id,
    body: message ?? null,
    mediaUrl: url ?? null,
    mediaType: filename ? "file" : null,
    fromMember: isGroup ? String(member).replace(/\D/g, "") : null,
    fromMemberName: isGroup ? (name ?? null) : null,
  });

  // 🆕 AUTO-REPLY AI — hanya chat personal (bukan grup), belum dioper ke manusia,
  // dan ada pesan teks. Dibungkus try/catch biar error AI nggak bikin webhook gagal.
  const adaTeks = typeof message === "string" && message.trim().length > 0;
  if (!isGroup && conversation.needs_human !== true && adaTeks && account.fonnte_device_token) {
    try {
      // Ambil beberapa pesan terakhir untuk konteks (biar AI nyambung antar pesan)
      const { data: lastMsgs } = await supabaseAdmin
        .from("chat_messages")
        .select("direction, body")
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: false })
        .limit(12);

      const riwayat = (lastMsgs ?? [])
        .reverse()
        .filter((m) => typeof m.body === "string" && m.body.trim())
        .map((m) => ({
          role: m.direction === "IN" ? ("user" as const) : ("assistant" as const),
          text: m.body as string,
        }));
      riwayat.pop(); // buang pesan terakhir (= pesan yg baru masuk), dikirim sbg pesanTerbaru

      const hasil = await balasOtomatisAI({ pesanTerbaru: message, riwayat });

      const balasan =
        hasil.action === "handoff"
          ? "Baik kak, untuk itu saya bantu teruskan ke tim kami dulu ya. Mohon ditunggu sebentar 🙏"
          : hasil.text;

      if (hasil.action === "handoff") {
        await supabaseAdmin
          .from("chat_conversations")
          .update({ needs_human: true })
          .eq("id", conversation.id);
      }

      const sent = await sendMessage({
        deviceToken: account.fonnte_device_token,
        target: conversation.customer_identifier,
        message: balasan,
      });
      await saveOutgoingMessage({
        conversationId: conversation.id,
        body: balasan,
        senderUserId: process.env.AI_BOT_USER_ID!,
        fonnteMessageId: sent.id?.[0] ?? null,
      });
    } catch (err) {
      console.error("[webhook/whatsapp] AI auto-reply gagal:", err);
      // sengaja tidak throw — biar webhook tetap 200 & pesan masuk tetap tersimpan
    }
  }

  return NextResponse.json({ success: true });
}