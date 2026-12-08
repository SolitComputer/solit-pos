import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/services/supabaseAdmin";
import { withAuth, AuthUser, PERMISSIONS } from "@/lib/auth";
import { generateInvoice } from "@/lib/invoice";
import { sendWhatsapp, buildPaymentMessage } from "@/service/whatsapp";
import { logActivity } from "@/lib/activityLogger";
import { recordOutflow } from "@/lib/accessoryOutflow";
import { ACCESSORY_ONLY_SALES_ROLES, UserRole, isJogjaBranchLockedRole } from "@/lib/permissions";
import { buildLineItemsFromTxItems } from "@/lib/receiptItems";
import { markLoansSoldOnSale } from "@/lib/itemLoanSync";

function toNumber(value: any): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === "number") return value;
    const num = parseFloat(String(value).trim().replace(",", ".")); 
    return isNaN(num) ? 0 : num;
}

const SELLER_FOLLOWUP_DAYS: Record<string, number> = { USER: 7, PEDAGANG: 3 };
function nextFollowupISO(sellerType: string, from: Date = new Date()): string {
    const days = SELLER_FOLLOWUP_DAYS[sellerType] ?? 7;
    const next = new Date(from);
    next.setDate(next.getDate() + days);
    return next.toISOString();
}

async function handler(req: NextRequest, ctx: { params: any }, user: AuthUser) {
    try {
        const body = await req.json();

        let laptopUnits: Array<{
            unit_id: string; laptop_id: string; laptop_name: string;
            serial_number: string; grade?: string | null;
            cost_price?: number; selling_price?: number;
        }> = [];

        if (Array.isArray(body.units) && body.units.length > 0) {
            laptopUnits = body.units
                .filter((u: any) => (u.unit_type ?? "laptop") === "laptop")
                .map((u: any) => ({
                    unit_id: u.unit_id,
                    laptop_id: u.laptop_id,
                    laptop_name: u.laptop_name,
                    serial_number: u.serial_number,
                    grade: u.grade ?? null,
                    cost_price: toNumber(u.purchase_price || u.cost_price || u.selling_price || 0),
                    selling_price: toNumber(u.selling_price || 0),
                }));
        } else if (body.unit_id) {
            const { data: unit, error: unitError } = await supabase
                .from("laptop_units")
                .select(`*, laptop:laptops ( id, laptop_name, brand, cpu, ram, storage, gpu, display, qty, selling_price )`)
                .eq("id", body.unit_id)
                .single();
            if (unitError || !unit)
                return NextResponse.json({ success: false, message: "Unit tidak ditemukan" }, { status: 404 });
            if (unit.status !== "SIAP_JUAL")
                return NextResponse.json({ success: false, message: `Unit tidak tersedia (status: ${unit.status})` }, { status: 400 });

            laptopUnits = [{
                unit_id: unit.id, laptop_id: unit.laptop.id, laptop_name: unit.laptop.laptop_name,
                serial_number: unit.serial_number, grade: unit.grade,
                cost_price: toNumber(unit.purchase_price),
                selling_price: Number(unit.selling_price) || 0,
            }];
        }

        // ─────────────────────────────────────────────────────────────────────
        // 1b. Aksesori BER-SN (serialized, dari accessory_units) — item yang
        // dipilih lewat "Cari & Tambah Serial Number" dengan unit_type
        // "accessory". BEDA dari aksesori quantity-based di bawah: yang ini
        // punya identitas fisik per-unit, jadi TIDAK lewat decrement stok
        // manual — statusnya di-klaim langsung di accessory_units, sama
        // seperti laptop_units.
        // ✅ FIX: sebelumnya item unit_type "accessory" di body.units di-
        // filter OUT total oleh .filter(unit_type === "laptop") di atas, dan
        // TIDAK PERNAH ditangkap di manapun — bukan masuk laptopUnits, bukan
        // masuk accessoriesInput (yang cuma baca body.accessories, field
        // terpisah). Makanya request SN aksesori doang selalu dianggap
        // "kosong" → selalu gagal "Minimal 1 unit atau aksesori harus dipilih".
        type AccUnitInput = {
            unit_id: string; accessory_id: string; serial_number: string;
            name: string; cost_price: number; selling_price: number;
        };
        let accessoryUnits: AccUnitInput[] = [];
        if (Array.isArray(body.units) && body.units.length > 0) {
            accessoryUnits = body.units
                .filter((u: any) => u.unit_type === "accessory")
                .map((u: any) => ({
                    unit_id: u.unit_id,
                    // Client kirim accessory_id lewat field "laptop_id" (di-
                    // reuse biar konsisten shape UnitItem) — lihat
                    // CreatePaymentClient.tsx handleSelectSnResult.
                    accessory_id: u.laptop_id,
                    serial_number: u.serial_number,
                    name: u.laptop_name,
                    cost_price: toNumber(u.purchase_price || 0),
                    selling_price: toNumber(u.selling_price || 0),
                }));
        }

        // ─────────────────────────────────────────────────────────────────────
        // 2. Aksesori quantity-based (bonus = harga 0)
        // ─────────────────────────────────────────────────────────────────────
        type AccInput = { accessory_id: string; name: string; quantity: number; unit_price: number; is_bonus: boolean };
        const accessoriesInput: AccInput[] = Array.isArray(body.accessories)
            ? body.accessories
                .filter((a: any) => a?.accessory_id && Number(a.quantity) > 0)
                .map((a: any) => ({
                    accessory_id: String(a.accessory_id),
                    name: String(a.name ?? "Aksesori"),
                    quantity: Math.max(1, Math.trunc(Number(a.quantity) || 1)),
                    unit_price: a.is_bonus ? 0 : toNumber(a.unit_price),
                    is_bonus: Boolean(a.is_bonus),
                }))
            : [];

        // ── Mode pembayaran: DIRECT (lunas langsung) vs PENDING (DP/Ambil Dulu) ──
        // Ecommerce tetap pakai flag is_ecommerce lama (selalu PACKING, terpisah dari DP/Ambil Dulu).
        const isEcommerceEarly = Boolean(body.is_ecommerce);
        const isPendingDp = body.payment_mode === "PENDING" && !isEcommerceEarly;
        const dpAmountInput = isPendingDp ? Math.max(0, Math.round(Number(body.dp_amount) || 0)) : 0;
        const isAmbilDulu = isPendingDp && dpAmountInput === 0;
        const isDP = isPendingDp && dpAmountInput > 0;

        // ── Role Customer Service hanya boleh transaksi aksesoris (tanpa laptop) ──
        if (ACCESSORY_ONLY_SALES_ROLES.includes(user.role as UserRole) && laptopUnits.length > 0) {
            return NextResponse.json({
                success: false,
                message: "Customer Service hanya bisa membuat transaksi aksesoris (tanpa unit laptop).",
            }, { status: 403 });
        }

        // Minimal 1 item (laptop ATAU aksesori quantity-based ATAU aksesori ber-SN)
        if (laptopUnits.length === 0 && accessoriesInput.length === 0 && accessoryUnits.length === 0)
            return NextResponse.json({ success: false, message: "Minimal 1 unit atau aksesori harus dipilih" }, { status: 400 });

        const laptopUnitIds = laptopUnits.map(u => u.unit_id);
        // Simpan status ASLI tiap unit (dipakai untuk revert klaim kalau nanti
        // insert transaksi gagal / ada unit yang direbut transaksi lain).
        const originalStatusById = new Map<string, string>();

        // 3. Validasi harga modal laptop
        const invalidLaptopUnits = laptopUnits.filter(u => !u.cost_price || u.cost_price <= 0);
        if (invalidLaptopUnits.length > 0) {
            const sns = invalidLaptopUnits.map(u => u.serial_number).join(", ");
            return NextResponse.json({
                success: false,
                message: `❌ HARGA MODAL kosong/nol! Unit: ${sns}. Set harga modal di Laptops → Units dulu.`,
            }, { status: 400 });
        }

        // 4a. Validasi ketersediaan laptop
        if (laptopUnitIds.length > 0) {
            const { data: checks, error: e } = await supabase
                .from("laptop_units").select("id, serial_number, status").in("id", laptopUnitIds);
            if (e) throw e;
            for (const u of checks ?? []) originalStatusById.set(u.id, u.status);

            // Unit berstatus DALAM_PENYIAPAN (masuk alur Penyiapan Barang) tapi
            // preparation order-nya sudah SELESAI & belum pernah dibuatkan
            // transaksi tetap dianggap tersedia. Tanpa pengecualian ini, unit
            // SELAMANYA nyangkut di DALAM_PENYIAPAN karena tidak ada endpoint
            // lain yang mengembalikannya ke SIAP_JUAL setelah barang selesai
            // diantar/diambil customer — ini penyebab "Unit laptop tidak
            // tersedia" saat klik "Lanjut ke Pembayaran" dari halaman Penyiapan.
            const stuckInPrepIds = (checks ?? [])
                .filter(u => u.status === "DALAM_PENYIAPAN")
                .map(u => u.id);
            const releasedFromPrep = new Set<string>();
            if (stuckInPrepIds.length > 0) {
                const { data: prepItems } = await supabase
                    .from("preparation_items")
                    .select("unit_id, preparation_id")
                    .in("unit_id", stuckInPrepIds);
                const prepIds = [...new Set((prepItems ?? []).map((p: any) => p.preparation_id))];
                if (prepIds.length > 0) {
                    const { data: doneOrders } = await supabase
                        .from("preparation_orders")
                        .select("id, transaction_invoice")
                        .in("id", prepIds)
                        .eq("status", "SELESAI")
                        .is("transaction_invoice", null);
                    const doneOrderIds = new Set((doneOrders ?? []).map((o: any) => o.id));
                    for (const it of prepItems ?? []) {
                        if (doneOrderIds.has(it.preparation_id)) releasedFromPrep.add(it.unit_id);
                    }
                }
            }

            // ✅ NEW: MINUS_SIAP_JUAL dianggap "tersedia" juga — unit minus yang
            // dijual lewat Kelompok MSJ. Statusnya nanti diklaim atomik di 4c.
            const notAvailable = (checks ?? []).filter(
                u => u.status !== "SIAP_JUAL" && u.status !== "MINUS_SIAP_JUAL" && !releasedFromPrep.has(u.id)
            );
            if (notAvailable.length > 0)
                return NextResponse.json({ success: false, message: `Unit laptop tidak tersedia: ${notAvailable.map(u => u.serial_number).join(", ")}` }, { status: 409 });
        }

        // 4b. Validasi ketersediaan + ambil data aksesori (buy_price, stok)
        const accMap = new Map<string, { id: string; name: string; buy_price: number; sell_price: number; stock: number }>();
        const accQtyById = new Map<string, number>();
        if (accessoriesInput.length > 0) {
            const accIds = [...new Set(accessoriesInput.map(a => a.accessory_id))];
            const { data: accRows, error: accErr } = await supabase
                .from("accessories").select("id, name, buy_price, sell_price, stock").in("id", accIds);
            if (accErr) throw accErr;
            for (const r of accRows ?? [])
                accMap.set(r.id, { id: r.id, name: r.name, buy_price: Number(r.buy_price) || 0, sell_price: Number(r.sell_price) || 0, stock: Number(r.stock) || 0 });

            for (const a of accessoriesInput)
                accQtyById.set(a.accessory_id, (accQtyById.get(a.accessory_id) ?? 0) + a.quantity);

            for (const [accId, needQty] of accQtyById) {
                const row = accMap.get(accId);
                if (!row) return NextResponse.json({ success: false, message: `Aksesori tidak ditemukan (${accId})` }, { status: 404 });
                if (row.stock < needQty)
                    return NextResponse.json({ success: false, message: `Stok aksesori "${row.name}" kurang (tersedia ${row.stock}, diminta ${needQty})` }, { status: 409 });
            }
        }

        // 4b2. Validasi ketersediaan aksesori BER-SN
        const accUnitMap = new Map<string, { id: string; accessory_id: string; status: string }>();
        if (accessoryUnits.length > 0) {
            const accUnitIds = accessoryUnits.map(u => u.unit_id);
            const { data: accUnitRows, error: accUnitErr } = await supabase
                .from("accessory_units").select("id, accessory_id, status").in("id", accUnitIds);
            if (accUnitErr) throw accUnitErr;
            for (const r of accUnitRows ?? []) accUnitMap.set(r.id, { id: r.id, accessory_id: r.accessory_id, status: r.status });

            // ✅ NEW: MINUS_SIAP_JUAL juga dianggap tersedia (dijual via Kelompok MSJ borongan).
            const okAccStatus = new Set(["TERSEDIA", "MINUS_SIAP_JUAL"]);
            const notAvailableAcc = accessoryUnits.filter(u => !okAccStatus.has(accUnitMap.get(u.unit_id)?.status ?? ""));
            if (notAvailableAcc.length > 0) {
                const sns = notAvailableAcc.map(u => u.serial_number).join(", ");
                return NextResponse.json({ success: false, message: `Unit aksesori tidak tersedia: ${sns}` }, { status: 409 });
            }
        }

        const invoice_number = await generateInvoice();
        const deal_price = Number(body.amount) || 0;

        if (isDP && dpAmountInput >= deal_price) {
            return NextResponse.json({
                success: false,
                message: "Nominal DP harus lebih kecil dari harga deal. Kalau bayar penuh, gunakan Payment Transaksi (langsung lunas), bukan DP.",
            }, { status: 400 });
        }

        // deal price per laptop unit
        const unitPriceMap = new Map<string, number>();
        if (Array.isArray(body.unit_prices))
            for (const p of body.unit_prices)
                if (p?.unit_id) unitPriceMap.set(String(p.unit_id), toNumber(p.deal_price));
        const perUnitFallback = laptopUnits.length > 0 ? Math.round(deal_price / laptopUnits.length) : 0;

        // inventory = modal laptop + modal aksesori quantity-based + modal aksesori ber-SN
        const laptopInventory = laptopUnits.reduce((s, u) => s + (u.cost_price ?? 0), 0);
        const accessoryInventory = accessoriesInput.reduce((s, a) => s + (accMap.get(a.accessory_id)?.buy_price ?? 0) * a.quantity, 0);
        const accessoryUnitInventory = accessoryUnits.reduce((s, u) => s + (u.cost_price ?? 0), 0);
        const inventory_price = laptopInventory + accessoryInventory + accessoryUnitInventory;

        // Cabang transaksi — hanya terima nilai valid, selain itu jatuh ke UTAMA.
        // Role Solit Jogja DIPAKSA JOGJA (tidak bisa di-bypass dari client).
        const txRoles = user.roles ?? [user.role];
        const branch = isJogjaBranchLockedRole(txRoles)
            ? "JOGJA"
            : (body.branch === "JOGJA" ? "JOGJA" : "UTAMA");

        const payment_method = body.payment_method || "CASH";
        const is_trade_in = Boolean(body.is_trade_in);
        const trade_in_value = is_trade_in ? (Number(body.trade_in_value) || 0) : 0;
        const trade_in_cash = is_trade_in ? (Number(body.trade_in_cash) || 0) : 0;

        const isTfCash = payment_method === "TF_CASH";
        const amount_method_1 = isTfCash ? (Number(body.amount_method_1) || 0) : 0;
        const amount_method_2 = isTfCash ? (Number(body.amount_method_2) || 0) : 0;
        if (isTfCash && (amount_method_1 + amount_method_2) !== deal_price)
            return NextResponse.json({ success: false, message: `Total TF+Cash (${amount_method_1 + amount_method_2}) ≠ harga deal (${deal_price})` }, { status: 400 });

        const gross_profit = deal_price - inventory_price;
        const profitStatus = gross_profit > 0 ? "✓ PROFIT" : gross_profit < 0 ? "⚠️ LOSS" : "➖ BREAK EVEN";

        // ✅ FIX: dulu tidak ada penanda apa pun kalau deal_price jauh di
        // bawah harga jual resmi (selling_price) unit — potensi "sweetheart
        // deal" tanpa jejak anomali, meski masih di atas modal (jadi tidak
        // kena label LOSS di atas). Tidak diblokir (diskon besar bisa
        // legitimate — approval tetap di luar sistem), tapi ditandai di
        // activity log biar kelihatan saat direview.
        const listedTotal = laptopUnits.reduce((s, u) => s + (u.selling_price ?? 0), 0);
        const discountPct = listedTotal > 0 ? Math.round((1 - deal_price / listedTotal) * 100) : 0;
        const discountFlag = discountPct >= 15 ? ` ⚠️ DISKON ${discountPct}% dari harga jual` : "";

        const isEcommerce = isEcommerceEarly;
        const txStatus = isEcommerce ? "PACKING" : isDP ? "RESERVED" : isAmbilDulu ? "HELD" : "PAID";
        // Status unit MENGIKUTI status transaksi selama masih pending (bukan cuma "RESERVED" generik).
        // Baru jadi SOLD ketika transaksi benar-benar lunas (dilakukan lewat FU / confirm-payment).
        const laptopUnitStatus = txStatus === "PAID" ? "SOLD" : txStatus; // "PACKING" | "RESERVED" | "HELD"

        // ── Display name & primary unit (handle aksesori-saja, termasuk ber-SN) ──
        const hasLaptops = laptopUnits.length > 0;
        const primaryUnit = hasLaptops ? laptopUnits[0] : null;
        const totalAccQty = accessoriesInput.reduce((s, a) => s + a.quantity, 0) + accessoryUnits.length;

        const allAccessoryNames = [
            ...accessoriesInput.map(a => a.quantity > 1 ? `${a.name} x${a.quantity}` : a.name),
            ...accessoryUnits.map(u => u.name),
        ];

        let displayLaptopName: string;
        if (hasLaptops) {
            displayLaptopName = laptopUnits.length > 1
                ? `${primaryUnit!.laptop_name} (+${laptopUnits.length - 1} unit)`
                : primaryUnit!.laptop_name;
            if (totalAccQty > 0) displayLaptopName += ` + ${totalAccQty} aksesori`;
        } else {
            // ✅ FIX: sebelumnya selalu baca accessoriesInput[0] — kalau yang
            // dipilih cuma aksesori BER-SN, accessoriesInput kosong dan ini
            // CRASH (TypeError). Sekarang pakai gabungan keduanya.
            displayLaptopName = allAccessoryNames.length === 1
                ? allAccessoryNames[0]
                : `${allAccessoryNames[0]} (+${allAccessoryNames.length - 1} item)`;
        }
        const displaySN = [
            ...laptopUnits.map(u => u.serial_number),
            ...accessoryUnits.map(u => u.serial_number),
        ].join(", ") || "-";

        // ─────────────────────────────────────────────────────────────────────
        // 4c. ✅ FIX RACE "jual dobel": KLAIM unit secara ATOMIK sebelum insert.
        // Dulu status unit baru di-set setelah transaksi dibuat, dengan
        // `.update(...).in("id", ids)` tanpa syarat — jadi dua kasir yang proses
        // unit sama nyaris bersamaan sama-sama lolos cek "SIAP_JUAL" lalu
        // dua-duanya menandai unit terjual (1 unit fisik terjual 2x).
        //
        // Sekarang kita update dengan filter status pra-jual. Postgres mengunci
        // baris saat UPDATE, jadi request kedua meng-evaluasi ulang WHERE-nya
        // SETELAH request pertama commit → statusnya sudah bukan pra-jual →
        // 0 baris ter-update untuk unit itu → jumlah klaim < jumlah diminta →
        // kita deteksi konflik, revert, dan tolak. Tidak butuh migrasi DB.
        const revertClaim = async (ids: string[]) => {
            await Promise.all(ids.map((uid) =>
                supabase.from("laptop_units").update({
                    status: originalStatusById.get(uid) ?? "SIAP_JUAL",
                    reserved_by: null,
                    reserved_invoice: null,
                }).eq("id", uid)
            ));
        };

        let claimedIds: string[] = [];
        if (laptopUnitIds.length > 0) {
            const { data: claimed, error: claimErr } = await supabase
                .from("laptop_units")
                .update({
                    status: laptopUnitStatus,
                    reserved_by: laptopUnitStatus === "RESERVED" ? body.customer_name : null,
                    reserved_invoice: laptopUnitStatus === "RESERVED" ? invoice_number : null,
                })
                .in("id", laptopUnitIds)
                // Hanya klaim unit yang MASIH di status pra-jual (semua id di sini
                // sudah lolos validasi ketersediaan di atas, jadi pra-statusnya
                // pasti salah satu dari tiga ini).
                // ✅ NEW: MINUS_SIAP_JUAL ditambahkan — unit minus-siap-jual (lewat
                // Kelompok MSJ borongan) juga boleh diklaim jadi SOLD/pending.
                .in("status", ["SIAP_JUAL", "DALAM_PENYIAPAN", "MINUS_SIAP_JUAL"])
                .select("id");
            if (claimErr) throw claimErr;
            claimedIds = (claimed ?? []).map((c: any) => c.id);
            if (claimedIds.length !== laptopUnitIds.length) {
                // Ada unit yang barusan direbut transaksi lain → revert yang
                // sempat ke-klaim, lalu tolak. Kasir bisa ulangi dari awal.
                if (claimedIds.length > 0) await revertClaim(claimedIds);
                return NextResponse.json({
                    success: false,
                    message: "Sebagian unit baru saja terjual/dipakai di transaksi lain. Silakan ulangi transaksi.",
                }, { status: 409 });
            }
        }

        // 4c2. Klaim ATOMIK aksesori BER-SN — pola sama persis dengan klaim
        // laptop_units di atas, supaya 2 kasir tidak bisa jual unit fisik
        // yang sama 2x. Status "TERJUAL" mengikuti konvensi yang sudah dipakai
        // di UnifiedBarangContent.tsx untuk accessory_units.
        // ⚠️ ASUMSI YANG PERLU DIVERIFIKASI: untuk transaksi PENDING (DP/
        // Ambil Dulu/E-Commerce), baris ini set status accessory_units ke
        // txStatus yang sama (mis. "PACKING"/"RESERVED"/"HELD") — meniru pola
        // laptop_units. Kalau kolom status di accessory_units cuma punya CHECK
        // constraint untuk TERSEDIA/TERJUAL saja, update ini GAGAL (aman,
        // di-throw & di-revert, bukan korup data) untuk transaksi PENDING —
        // tolong tes dulu skenario ini kalau kamu pakai DP/Ambil Dulu untuk
        // aksesori ber-SN.
        const accessoryUnitStatus = txStatus === "PAID" ? "TERJUAL" : txStatus;
        // ✅ FIX: revert ke status ASLI (TERSEDIA / MINUS_SIAP_JUAL) dari accUnitMap,
        // bukan hard-code TERSEDIA — kalau tidak, SN aksesori dari Kelompok MSJ
        // berubah status saat payment gagal & "hilang" dari kelompoknya.
        const revertAccUnitClaim = async (ids: string[]) => {
            await Promise.all(ids.map((uid) =>
                supabase.from("accessory_units")
                    .update({ status: accUnitMap.get(uid)?.status ?? "TERSEDIA" })
                    .eq("id", uid)
            ));
        };
        let claimedAccUnitIds: string[] = [];
        if (accessoryUnits.length > 0) {
            const accUnitIdsToClaim = accessoryUnits.map(u => u.unit_id);
            const { data: claimedAcc, error: claimAccErr } = await supabase
                .from("accessory_units")
                .update({ status: accessoryUnitStatus })
                .in("id", accUnitIdsToClaim)
                // ✅ NEW: terima TERSEDIA & MINUS_SIAP_JUAL — unit MSJ juga bisa diklaim.
                .in("status", ["TERSEDIA", "MINUS_SIAP_JUAL"])
                .select("id");
            if (claimAccErr) {
                if (claimedIds.length > 0) await revertClaim(claimedIds);
                throw claimAccErr;
            }
            claimedAccUnitIds = (claimedAcc ?? []).map((c: any) => c.id);
            if (claimedAccUnitIds.length !== accUnitIdsToClaim.length) {
                if (claimedIds.length > 0) await revertClaim(claimedIds);
                if (claimedAccUnitIds.length > 0) await revertAccUnitClaim(claimedAccUnitIds);
                return NextResponse.json({
                    success: false,
                    message: "Sebagian unit aksesori baru saja terjual/dipakai di transaksi lain. Silakan ulangi transaksi.",
                }, { status: 409 });
            }
        }

        // 5. Insert transaction
        const { data: transaction, error: txError } = await supabase
            .from("transactions").insert({
                invoice_number,
                sales_id: user.id, sales_name: user.name, employee_role: user.role,
                customer_name: body.customer_name,
                customer_type: body.customer_type || "UMUM",
                seller_type: body.seller_type === "PEDAGANG" ? "PEDAGANG" : "USER",
                company_name: body.company_name,
                customer_phone: body.customer_phone,

                laptop_id: hasLaptops ? primaryUnit!.laptop_id : null,
                unit_id: hasLaptops ? primaryUnit!.unit_id : null,
                laptop_name: displayLaptopName,
                serial_number: displaySN,
                unit_ids: laptopUnitIds.length > 0 ? laptopUnitIds : null,
                serial_numbers: laptopUnits.map(u => u.serial_number),

                deal_price, amount: deal_price, inventory_price, other: gross_profit,
                dp_amount: isDP ? dpAmountInput : 0,

                payment_method,
                payment_method_2: isTfCash ? (body.payment_method_2 || "CASH") : null,
                amount_method_1, amount_method_2,

                is_trade_in,
                trade_in_item: is_trade_in ? (body.trade_in_item || null) : null,
                trade_in_value, trade_in_cash,

                software_request: body.software_request,
                pickup_method: body.pickup_method, pickup_date: body.pickup_date,
                pickup_time: body.pickup_time, pickup_location: body.pickup_location,
                source_platform: body.source_platform, notes: body.notes,
                from_ads: Boolean(body.from_ads),
                payment_photo: body.payment_photo, latitude: body.latitude, longitude: body.longitude,

                              is_ecommerce: isEcommerce,
                ecommerce_platform: body.ecommerce_platform || null,
                ecommerce_order_id: body.ecommerce_order_id || null,

                branch, // ← cabang (UTAMA / JOGJA)

                customer_birth_date: body.customer_birth_date || null,
                status: txStatus,
                paid_at: txStatus === "PAID" ? new Date().toISOString() : null,
                item_kind: hasLaptops && (accessoriesInput.length > 0 || accessoryUnits.length > 0)
                    ? "mixed"
                    : hasLaptops
                        ? "laptop"
                        : "accessory",
            })
            .select().single();
        if (txError) {
            // Insert gagal setelah unit sudah diklaim → kembalikan status unit
            // supaya tidak nyangkut "terjual" padahal transaksi tidak jadi.
            if (claimedIds.length > 0) await revertClaim(claimedIds);
            if (claimedAccUnitIds.length > 0) await revertAccUnitClaim(claimedAccUnitIds);
            throw txError;
        }

        // 6. transaction_items (laptop + aksesori)
        const laptopItems = laptopUnits.map(u => ({
            transaction_id: transaction.id, invoice_number,
            item_type: "laptop",
            unit_id: u.unit_id, accessory_id: null, laptop_id: u.laptop_id,
            serial_number: u.serial_number, laptop_name: u.laptop_name, item_name: u.laptop_name,
            quantity: 1, is_bonus: false,
            selling_price: u.cost_price ?? 0,
            deal_price: unitPriceMap.get(u.unit_id) || perUnitFallback,
            grade: u.grade ?? null,
        }));

        let fallbackLaptopId = laptopUnits[0]?.laptop_id || body.laptop_id || null;
        if (!fallbackLaptopId && (accessoriesInput.length > 0 || accessoryUnits.length > 0)) {
            const { data: anyLaptop } = await supabase.from("laptops").select("id").limit(1).maybeSingle();
            if (anyLaptop?.id) fallbackLaptopId = anyLaptop.id;
        }

        const accessoryItems = accessoriesInput.map(a => ({
            transaction_id: transaction.id, invoice_number,
            item_type: "accessory",
            unit_id: null, accessory_id: a.accessory_id, laptop_id: fallbackLaptopId,
            serial_number: "-", laptop_name: a.name, item_name: a.name,
            quantity: a.quantity, is_bonus: a.is_bonus,
            selling_price: accMap.get(a.accessory_id)?.buy_price ?? 0, // modal
            deal_price: a.unit_price * a.quantity,                     // 0 kalau bonus
            grade: null,
        }));

        // Aksesori BER-SN — 1 baris = 1 unit fisik (quantity selalu 1). unit_id
        // sengaja dibiarkan null (bukan diisi accessory_units.id) karena belum
        // pasti kolom itu bebas dari FK constraint yang mengarah ke
        // laptop_units — serial number aslinya tetap tersimpan lewat kolom
        // "serial_number" yang memang teks bebas, jadi tetap bisa dilacak.
        const accessoryUnitTxItems = accessoryUnits.map(u => ({
            transaction_id: transaction.id, invoice_number,
            item_type: "accessory",
            unit_id: null, accessory_id: u.accessory_id, laptop_id: fallbackLaptopId,
            serial_number: u.serial_number, laptop_name: u.name, item_name: u.name,
            quantity: 1, is_bonus: false,
            selling_price: u.cost_price, // modal
            deal_price: unitPriceMap.get(u.unit_id) || 0,
            grade: null,
        }));

        const { error: itemsError } = await supabase
            .from("transaction_items").insert([...laptopItems, ...accessoryItems, ...accessoryUnitTxItems]);
        if (itemsError) {
            console.error("[transaction_items]", itemsError.message);
            // Item gagal insert → transaksi tanpa baris item = korup.
            // Revert klaim unit + hapus header supaya tidak ada transaksi hantu.
            if (claimedIds.length > 0) await revertClaim(claimedIds);
            if (claimedAccUnitIds.length > 0) await revertAccUnitClaim(claimedAccUnitIds);
            await supabase.from("transactions").delete().eq("id", transaction.id);
            return NextResponse.json(
                { success: false, message: "Gagal menyimpan item transaksi: " + itemsError.message },
                { status: 500 }
            );
        }

        // 6b. Catat DP awal — supaya otomatis ke-pickup sync cashflow (kalau 0 / Ambil Dulu, TIDAK dicatat)
        if (isDP && dpAmountInput > 0) {
            const { error: dpPayErr } = await supabase.from("transaction_payments").insert({
                transaction_id: transaction.id,
                invoice_number,
                amount: dpAmountInput,
                payment_type: "DP",
                payment_method,
                created_by_name: user.name,
            });
            if (dpPayErr) console.error("[transaction/create] gagal catat DP:", dpPayErr.message);
        }

        // 7. Status laptop_units SUDAH di-set secara atomik di langkah 4c (klaim unit).

        // 7b. Kurangi stok aksesori (atomik). Bonus & PACKING tetap dikurangi (barang keluar/dialokasikan).
        for (const [accId, qty] of accQtyById) {
            const { error: decErr } = await supabase.rpc("decrement_accessory_stock", { p_accessory_id: accId, p_qty: qty });
            if (decErr) console.error("[decrement_accessory_stock]", accId, decErr.message);

            await recordOutflow({
                accessory_id: accId,
                qty: qty,
                source_type: "transaction",
                transaction_invoice: invoice_number,
                notes: `Penjualan ${invoice_number}`,
                taken_by_role: "SALES",
                created_by: user.id
            });
        }

        // 7c. ✅ FIX (hardening): aksesoris BER-SN juga dicatat outflow dgn unit_id,
        // supaya saat EDIT, cancelOutflowByInvoice bisa lepas unit ini by-id
        // (tidak bergantung lookup SN yang bisa gagal krn typo/kapital).
        // qty: 0 → DISENGAJA, biar restockActiveOutflows TIDAK menggandakan
        // kolom accessories.stock (ber-SN pakai stok turunan dari jumlah unit,
        // bukan kolom stock). Unit tetap di-set BELUM_SIAP saat cancel krn
        // restock memfilter by unit_id, bukan by qty.
        for (const u of accessoryUnits) {
            await recordOutflow({
                accessory_id: u.accessory_id,
                unit_id: u.unit_id,
                qty: 0,
                source_type: "transaction",
                transaction_invoice: invoice_number,
                notes: `Penjualan ${invoice_number}`,
                taken_by_role: "SALES",
                created_by: user.id,
            });
        }

        // 8. Update qty laptop parent
        if (laptopUnitIds.length > 0) {
            const uniqueLaptopIds = [...new Set(laptopUnits.map(u => u.laptop_id))];
            await Promise.all(uniqueLaptopIds.map(async (lid) => {
                const { data: remaining } = await supabase
                    .from("laptop_units").select("id").eq("laptop_id", lid).eq("status", "SIAP_JUAL");
                const newQty = remaining?.length ?? 0;
                await supabase.from("laptops").update({
                    qty: newQty,
                    status: newQty <= 0 ? (isEcommerce ? "BELUM_SIAP" : "SOLD") : "SIAP_JUAL",
                }).eq("id", lid);
            }));
        }

        // 8b. AUTO-ARSIP — barang yang stoknya habis KARENA transaksi lunas ini
        //     otomatis pindah ke Arsip Barang. Non-fatal: kalau gagal, transaksi
        //     tetap sukses. archived_at di-set HANYA kalau masih NULL → tidak
        //     menimpa arsip manual & otomatis "berlaku per hari ini".
        //     Barang yang 0 karena Pengambilan Barang (Service/Kebutuhan) TIDAK
        //     lewat sini, jadi tetap di Data Barang.
        try {
            if (txStatus === "PAID") {
                const archivedAtISO = new Date().toISOString();

                // ✅ NEW: Tutup Kelompok MSJ yang unitnya ikut terjual di transaksi
                // ini. Ambil msj_group_id dari unit laptop & aksesoris yang barusan
                // terjual, lalu set kelompoknya SOLD + catat invoice. Non-fatal.
                try {
                    const soldLaptopIds = laptopUnitIds;
                    const soldAccUnitIds = accessoryUnits.map(u => u.unit_id);
                    const groupIdSet = new Set<string>();

                    if (soldLaptopIds.length > 0) {
                        const { data: lg } = await supabase.from("laptop_units")
                            .select("msj_group_id").in("id", soldLaptopIds).not("msj_group_id", "is", null);
                        for (const r of lg ?? []) if (r.msj_group_id) groupIdSet.add(r.msj_group_id);
                    }
                    if (soldAccUnitIds.length > 0) {
                        const { data: ag } = await supabase.from("accessory_units")
                            .select("msj_group_id").in("id", soldAccUnitIds).not("msj_group_id", "is", null);
                        for (const r of ag ?? []) if (r.msj_group_id) groupIdSet.add(r.msj_group_id);
                    }
                    if (groupIdSet.size > 0) {
                        // ✅ FIX: dulu kelompok langsung SOLD walau masih ada SN lain
                        // yang belum terjual → SN sisa ikut "hilang". Sekarang kelompok
                        // baru ditutup kalau sudah tidak ada SN MINUS_SIAP_JUAL tersisa
                        // (cek + update atomik di 1 statement SQL lewat RPC).
                        const { error: closeErr } = await supabase.rpc("close_msj_groups_if_empty", {
                            p_group_ids: [...groupIdSet],
                            p_invoice: invoice_number,
                        });
                        if (closeErr) console.error("[transaction/create] cek tutup kelompok MSJ gagal (non-fatal):", closeErr.message);
                    }
                } catch (gErr: any) {
                    console.error("[transaction/create] tutup kelompok MSJ gagal (non-fatal):", gErr?.message ?? gErr);
                }

                // Laptop: arsip kalau SEMUA unit model ini sudah tidak aktif.
                // "aktif" = status !== "SOLD" — sama persis dgn stok_tersedia
                // di UnifiedBarangContent.
                if (laptopUnitIds.length > 0) {
                    const archiveLaptopIds = [...new Set(laptopUnits.map(u => u.laptop_id))];
                    await Promise.all(archiveLaptopIds.map(async (lid) => {
                        const { count: activeCount } = await supabase
                            .from("laptop_units")
                            .select("id", { count: "exact", head: true })
                            .eq("laptop_id", lid)
                            .neq("status", "SOLD");
                        if ((activeCount ?? 0) === 0) {
                            await supabase.from("laptops")
                                .update({ archived_at: archivedAtISO, archived_by: user.name, archive_reason: "TRANSAKSI" })
                                .eq("id", lid)
                                .is("archived_at", null);
                        }
                    }));
                }

                // Aksesoris: arsip kalau stok efektif habis. Stok efektif =
                // unit ber-SN yang belum TERJUAL (kalau sudah pakai SN), atau
                // kolom stock manual (sudah dikurangi di langkah 7b). Sama
                // persis dgn derivedStock di /api/accessories.
                const affectedAccIds = new Set<string>([
                    ...accQtyById.keys(),
                    ...accessoryUnits.map(u => u.accessory_id),
                ]);
                await Promise.all([...affectedAccIds].map(async (accId) => {
                    const { data: accRow } = await supabase
                        .from("accessories")
                        .select("id, stock, archived_at, accessory_units(id, status)")
                        .eq("id", accId)
                        .single();
                    if (!accRow) return;
                    const accUnits = (accRow as any).accessory_units ?? [];
                    const effStock = accUnits.length > 0
                        ? accUnits.filter((u: any) => u.status !== "TERJUAL").length
                        : Number((accRow as any).stock) || 0;
                    if (effStock === 0 && (accRow as any).archived_at == null) {
                        await supabase.from("accessories")
                            .update({ archived_at: archivedAtISO, archived_by: user.name, archive_reason: "TRANSAKSI" })
                            .eq("id", accId)
                            .is("archived_at", null);
                    }
                }));
            }
        } catch (archErr: any) {
            console.error("[transaction/create] auto-arsip gagal (non-fatal):", archErr?.message ?? archErr);
        }

        // 9. Warranty — hanya laptop, hanya kalau sudah benar-benar PAID (bukan DP/Ambil-Dulu/Ecommerce)
        if (txStatus === "PAID" && laptopUnits.length > 0) {
            const warrantyDuration = Number(body.warranty_duration) || 30;
            const wStart = new Date(); const wEnd = new Date();
            wEnd.setDate(wEnd.getDate() + warrantyDuration);
            const warranties = laptopUnits.map(u => ({
                invoice_number, serial_number: u.serial_number.toUpperCase(),
                customer_name: body.customer_name, customer_phone: body.customer_phone || null,
                laptop_name: u.laptop_name, laptop_id: u.laptop_id, unit_id: u.unit_id,
                warranty_start: wStart.toISOString().split("T")[0],
                warranty_end: wEnd.toISOString().split("T")[0],
                warranty_duration: warrantyDuration, status: "ACTIVE", created_by: user.name,
            }));
            const { error: wErr } = await supabase.from("warranties").insert(warranties);
            if (wErr) console.error("[warranty insert]", wErr.message);
        }

        // 9b. ✅ Peminjaman: kalau transaksi ini LANGSUNG lunas (cash, txStatus
        // "PAID"), unit laptop & aksesoris ber-SN sudah jadi SOLD/TERJUAL di
        // klaim atomik langkah 4c — jadi pinjaman aktif untuk unit itu otomatis
        // ditutup (PENDING/APPROVED → SOLD) & pindah ke Riwayat. Untuk transaksi
        // PENDING (DP/HELD/PACKING) unit BELUM terjual di sini, jadi sengaja
        // tidak disentuh — penutupan pinjamannya terjadi nanti di confirm-payment.
        // Non-blocking: gagal sinkron tidak membatalkan transaksi yang sukses.
        // ✅ Peminjaman: unit yang dipakai di transaksi ini — LUNAS (PAID) MAUPUN
        // PENDING (DP/Ambil Dulu/Packing) — kalau lagi DIPINJAM langsung jadi
        // "Terjual" & pindah ke Riwayat. Kalau nanti transaksinya dibatalkan/
        // di-restore, pinjaman balik "Dipinjam" lewat revertLoansOnCancel.
        // Non-blocking: gagal sinkron tidak membatalkan transaksi yang sukses.
        {
            const soldUnitIds = [
                ...laptopUnitIds,
                ...accessoryUnits.map(u => u.unit_id),
            ];
            try { await markLoansSoldOnSale(supabase, soldUnitIds, invoice_number); } catch { /* best-effort */ }
        }

        // 10. Seller follow-up — SKIP untuk E-Commerce (PACKING), biar tidak masuk Manajemen Seller
        if (body.customer_phone && !isEcommerce) {
            const sellerType = body.seller_type === "PEDAGANG" ? "PEDAGANG" : "USER";
            const nowISO = new Date().toISOString();
            const nextISO = nextFollowupISO(sellerType);
            try {
                const { data: existing } = await supabase
                    .from("seller_followups").select("id, purchase_count")
                    .eq("customer_phone", body.customer_phone).maybeSingle();
                if (existing) {
                    await supabase.from("seller_followups").update({
                        transaction_id: transaction.id, invoice_number,
                        customer_name: body.customer_name, seller_type: sellerType,
                        last_purchase_at: nowISO, next_followup_at: nextISO,
                        purchase_count: (existing.purchase_count ?? 1) + 1,
                        closed_by: user.name, is_active: true, updated_at: nowISO,
                    }).eq("id", existing.id);
                } else {
                    await supabase.from("seller_followups").insert({
                        transaction_id: transaction.id, invoice_number,
                        customer_name: body.customer_name, customer_phone: body.customer_phone,
                        seller_type: sellerType, last_purchase_at: nowISO, next_followup_at: nextISO,
                        purchase_count: 1, closed_by: user.name, is_active: true,
                    });
                }
            } catch (e: any) { console.error("[seller_followup]", e?.message ?? e); }
        }

        // 11. Activity log
        await logActivity({
            userId: user.id, userName: user.name, userRole: user.role,
            action: "CREATE", entity: "transaction", entityId: transaction.id,
            entityLabel: `${invoice_number} — ${body.customer_name} (${laptopUnits.length} unit, ${totalAccQty} aksesori) [${txStatus}]${isEcommerce ? ` via ${body.ecommerce_platform}` : ""} | ${profitStatus} Rp${Math.abs(gross_profit).toLocaleString("id-ID")}${discountFlag}`,
            afterData: transaction,
        });

        // 12. WhatsApp (non-blocking) — tetap
        if (body.customer_phone) {
            // Array TERPISAH khusus buat struk WA — bukan reuse laptopItems/
            // accessoryItems, karena field official_price ini tidak ada di
            // skema tabel transaction_items dan tidak boleh ikut ke payload
            // insert di langkah 6 sebelumnya.
            const receiptItemsForWA = [
                ...laptopItems.map((li) => ({
                    item_type: li.item_type,
                    item_name: li.item_name,
                    serial_number: li.serial_number,
                    quantity: li.quantity,
                    deal_price: li.deal_price,
                    is_bonus: li.is_bonus,
                    official_price:
                        (laptopUnits.find((u) => u.unit_id === li.unit_id)?.selling_price ?? 0) * li.quantity,
                })),
                ...accessoryItems.map((ai) => ({
                    item_type: ai.item_type,
                    item_name: ai.item_name,
                    serial_number: ai.serial_number,
                    quantity: ai.quantity,
                    deal_price: ai.deal_price,
                    is_bonus: ai.is_bonus,
                    official_price:
                        (accMap.get(ai.accessory_id)?.sell_price ?? 0) * ai.quantity,
                })),
                ...accessoryUnitTxItems.map((au) => ({
                    item_type: au.item_type,
                    item_name: au.item_name,
                    serial_number: au.serial_number,
                    quantity: au.quantity,
                    deal_price: au.deal_price,
                    is_bonus: au.is_bonus,
                    official_price:
                        (accessoryUnits.find((u) => u.serial_number === au.serial_number)?.selling_price ?? 0) * au.quantity,
                })),
            ];

            const message = buildPaymentMessage({
                customer_name: body.customer_name, invoice_number,
                laptop_name: displayLaptopName, serial_number: displaySN,
                amount: deal_price, payment_method,
                pickup_method: body.pickup_method, pickup_date: body.pickup_date,
                pickup_time: body.pickup_time, pickup_location: body.pickup_location,
                software_request: body.software_request, customer_type: body.customer_type,
                items: buildLineItemsFromTxItems(receiptItemsForWA),
            });
            const waTimeout = new Promise<boolean>((r) => setTimeout(() => r(false), 15_000));
            try { await Promise.race([sendWhatsapp(body.customer_phone, message), waTimeout]); }
            catch (e: any) { console.error("[WA]", e?.message ?? e); }
        }

        const pendingLabel = isDP
            ? `DP diterima Rp${dpAmountInput.toLocaleString("id-ID")}, sisa Rp${(deal_price - dpAmountInput).toLocaleString("id-ID")}`
            : isAmbilDulu
                ? "Status: Ambil Dulu (belum bayar)"
                : isEcommerce
                    ? "Status: Packing (menunggu dana cair)"
                    : `${profitStatus} Rp${Math.abs(gross_profit).toLocaleString("id-ID")}`;

        return NextResponse.json({
            success: true, data: transaction, invoice_number,
            message: `✓ Transaksi berhasil (${laptopUnits.length} unit, ${totalAccQty} aksesori) | ${pendingLabel}`,
        });
    } catch (err: any) {
        console.error("[transaction/create]", err);
        const message = err?.message ?? "Unknown error";
        return NextResponse.json({ success: false, message }, { status: 500 });
    }
}

export const POST = withAuth(handler, PERMISSIONS.CREATE_TRANSACTION);