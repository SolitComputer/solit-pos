import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/services/supabase";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { logActivity } from "@/lib/activityLogger";
import { ITEM_OUTFLOW_ROLES, expandRolesWithParents } from "@/lib/permissions";
import { checkDynamicPageAccess } from "@/lib/dynamicPermissions";
import { recalcAccessoryParentStock } from "@/lib/accessoryStock";

const VALID_TYPES = ["SERVICE", "KEBUTUHAN", "LAIN"] as const;


async function getHandler(req: NextRequest, _ctx: unknown, _user: AuthUser) {
    try {
        const { searchParams } = new URL(req.url);
        const type = searchParams.get("type");

        const wantsAll = !type || type === "ALL";
        const wantsItemOutflows = wantsAll || (VALID_TYPES as readonly string[]).includes(type as string);
        const wantsTransaksi = wantsAll || type === "TRANSAKSI";
        const wantsService = wantsAll || type === "SERVICE";

        // ── Bagian 1: pengambilan manual (SERVICE / KEBUTUHAN) — dari item_outflows ──
        let manualRows: any[] = [];
        if (wantsItemOutflows) {
            let query = supabase
                .from("item_outflows")
                .select("*")
                .order("created_at", { ascending: false });

            if (type && (VALID_TYPES as readonly string[]).includes(type)) {
                query = query.eq("outflow_type", type);
            }

            const { data, error } = await query;
            if (error) {
                return NextResponse.json(
                    { success: false, message: error.message },
                    { status: 400 }
                );
            }
            manualRows = data ?? [];
        }

        // ── Bagian 2: penjualan aksesoris via transaksi — dari accessory_outflows ──
        // Sumber ini sudah otomatis tercatat & disinkronkan restore-nya oleh sistem
        // transaksi (transaction/create + restore), jadi tinggal ditampilkan di sini,
        // tidak perlu ditulis ulang.
        let transaksiRows: any[] = [];
        if (wantsTransaksi) {
            const { data: accOutflows, error: accErr } = await supabaseAdmin
                .from("accessory_outflows")
                .select("id, accessory_id, unit_id, qty, status, transaction_invoice, notes, created_at, is_audited, audited_by, audited_at, audit_cancel_reason, audit_cancelled_by, audit_cancelled_at")
                .eq("source_type", "transaction")
                .order("created_at", { ascending: false });

            if (accErr) {
                console.error("[item-outflows][GET] gagal ambil accessory_outflows:", accErr.message);
            } else if (accOutflows && accOutflows.length > 0) {
                const accessoryIds = [...new Set(accOutflows.map((o) => o.accessory_id).filter(Boolean))];
                const invoiceNumbers = [...new Set(accOutflows.map((o) => o.transaction_invoice).filter(Boolean))];
                // ✅ FIX: kumpulkan unit_id aksesori ber-SN supaya SN bisa di-resolve.
                // Tanpa ini, penjualan aksesori ber-SN (mis. HDD-483) tampil tanpa SN
                // di Pengambilan Barang — beda dari laptop & service yang sudah benar.
                const accUnitIds = [...new Set(accOutflows.map((o) => o.unit_id).filter(Boolean))];

                const [{ data: accessories }, { data: transactions }, { data: accUnitRows }] = await Promise.all([
                    accessoryIds.length > 0
                        ? supabaseAdmin.from("accessories").select("id, name").in("id", accessoryIds)
                        : Promise.resolve({ data: [] as any[] }),
                    invoiceNumbers.length > 0
                        ? supabaseAdmin.from("transactions").select("invoice_number, customer_name, sales_name").in("invoice_number", invoiceNumbers)
                        : Promise.resolve({ data: [] as any[] }),
                    accUnitIds.length > 0
                        ? supabaseAdmin.from("accessory_units").select("id, serial_number").in("id", accUnitIds)
                        : Promise.resolve({ data: [] as any[] }),
                ]);

                const accessoryNameMap = new Map((accessories ?? []).map((a: any) => [a.id, a.name]));
                const txMap = new Map((transactions ?? []).map((t: any) => [t.invoice_number, t]));
                const accUnitSnMap = new Map((accUnitRows ?? []).map((u: any) => [u.id, u.serial_number]));

                transaksiRows = accOutflows.map((o: any) => {
                    const tx = o.transaction_invoice ? txMap.get(o.transaction_invoice) : null;
                    return {
                        id: o.id,
                        outflow_type: "TRANSAKSI",
                        person_name: tx?.customer_name ?? "—",
                        item_kind: "ACCESSORY",
                        item_ref_id: o.accessory_id,
                        item_name: accessoryNameMap.get(o.accessory_id) ?? "Aksesoris",
                        purpose: o.notes ?? (o.transaction_invoice ? `Penjualan ${o.transaction_invoice}` : "Penjualan"),
                        nominal: null,
                        is_audited: Boolean(o.is_audited),
                        audited_by: o.audited_by ?? null,
                        audited_at: o.audited_at ?? null,
                        audit_cancel_reason: o.audit_cancel_reason ?? null,
                        audit_cancelled_by: o.audit_cancelled_by ?? null,
                        audit_cancelled_at: o.audit_cancelled_at ?? null,
                        created_by_name: tx?.sales_name ?? null,
                        created_by_role: null,
                        created_at: o.created_at,
                        status: o.status,
                        transaction_invoice: o.transaction_invoice,
                        serial_number: o.unit_id ? (accUnitSnMap.get(o.unit_id) ?? null) : null, // ✅ SN aksesori ber-SN
                    };
                });
            }
        }

        // ── Bagian 3: penjualan LAPTOP via transaksi — dari transaction_items ──
        // Satu baris transaction_items (item_type != accessory, punya unit_id/laptop_id)
        // = satu unit laptop yang keluar. Audit disimpan per-unit di sini.
        let transaksiLaptopRows: any[] = [];
        if (wantsTransaksi) {
            const { data: laptopItems, error: liErr } = await supabaseAdmin
                .from("transaction_items")
                .select("id, invoice_number, unit_id, laptop_id, item_type, accessory_id, created_at, is_audited, audited_by, audited_at, audit_cancel_reason, audit_cancelled_by, audit_cancelled_at")
                .order("created_at", { ascending: false });

            if (liErr) {
                console.error("[item-outflows][GET] gagal ambil transaction_items (laptop):", liErr.message);
            } else if (laptopItems && laptopItems.length > 0) {
                // Sama seperti logic di /api/transaction: baris dianggap "laptop" kalau
                // bukan accessory dan punya unit_id/laptop_id.
                const filtered = laptopItems.filter((it: any) => {
                    const isAccessory = it.item_type === "accessory" || (Boolean(it.accessory_id) && !it.unit_id);
                    return !isAccessory && (it.unit_id || it.laptop_id);
                });

                if (filtered.length > 0) {
                    const invoiceNumbers = [...new Set(filtered.map((it: any) => it.invoice_number).filter(Boolean))];
                    const unitIds = [...new Set(filtered.map((it: any) => it.unit_id).filter(Boolean))];

                    const [{ data: transactions }, { data: units }] = await Promise.all([
                        invoiceNumbers.length > 0
                            ? supabaseAdmin.from("transactions").select("invoice_number, customer_name, sales_name, status").in("invoice_number", invoiceNumbers)
                            : Promise.resolve({ data: [] as any[] }),
                        unitIds.length > 0
                            ? supabaseAdmin.from("laptop_units").select("id, laptop_id, serial_number").in("id", unitIds)
                            : Promise.resolve({ data: [] as any[] }),
                    ]);

                    const txMap = new Map((transactions ?? []).map((t: any) => [t.invoice_number, t]));
                    const unitMap = new Map((units ?? []).map((u: any) => [u.id, u]));

                    const allLaptopIds = [
                        ...new Set([
                            ...filtered.map((it: any) => it.laptop_id).filter(Boolean),
                            ...(units ?? []).map((u: any) => u.laptop_id).filter(Boolean),
                        ]),
                    ];
                    const { data: laptops } = allLaptopIds.length > 0
                        ? await supabaseAdmin.from("laptops").select("id, laptop_name").in("id", allLaptopIds)
                        : { data: [] as any[] };
                    const laptopNameMap = new Map((laptops ?? []).map((l: any) => [l.id, l.laptop_name]));

                    transaksiLaptopRows = filtered.map((it: any) => {
                        const tx = it.invoice_number ? txMap.get(it.invoice_number) : null;
                        const unit = it.unit_id ? unitMap.get(it.unit_id) : null;
                        const laptopId = it.laptop_id ?? unit?.laptop_id ?? null;

                        return {
                            id: it.id,
                            outflow_type: "TRANSAKSI",
                            person_name: tx?.customer_name ?? "—",
                            item_kind: "LAPTOP",
                            item_ref_id: it.unit_id ?? it.laptop_id ?? null,
                            item_name: (laptopId ? laptopNameMap.get(laptopId) : null) ?? "Laptop",
                            purpose: it.invoice_number ? `Penjualan ${it.invoice_number}` : "Penjualan",
                            nominal: null,
                            is_audited: Boolean(it.is_audited),
                            audited_by: it.audited_by ?? null,
                            audited_at: it.audited_at ?? null,
                            audit_cancel_reason: it.audit_cancel_reason ?? null,
                            audit_cancelled_by: it.audit_cancelled_by ?? null,
                            audit_cancelled_at: it.audit_cancelled_at ?? null,
                            created_by_name: tx?.sales_name ?? null,
                            created_by_role: null,
                            created_at: it.created_at,
                            status: tx?.status === "CANCELLED" ? "cancelled" : "active",
                            transaction_invoice: it.invoice_number,
                            serial_number: unit?.serial_number ?? null,
                        };
                    });
                }
            }
        }

        // ── Bagian 4: sparepart SERVICE (dari accessory_outflows source=service) ──
        let serviceRows: any[] = [];
        if (wantsService) {
            const { data: svcOutflows, error: svcErr } = await supabaseAdmin
                .from("accessory_outflows")
                .select("id, accessory_id, unit_id, qty, status, service_id, notes, created_at, is_audited, audited_by, audited_at")
                .eq("source_type", "service")
                .eq("status", "active")
                .order("created_at", { ascending: false });

            if (svcErr) {
                console.error("[item-outflows][GET] gagal ambil accessory_outflows (service):", svcErr.message);
            } else if (svcOutflows && svcOutflows.length > 0) {
                const accIds = [...new Set(svcOutflows.map((o) => o.accessory_id).filter(Boolean))];
                const unitIds = [...new Set(svcOutflows.map((o) => o.unit_id).filter(Boolean))];
                const serviceIds = [...new Set(svcOutflows.map((o) => o.service_id).filter(Boolean))];

                const [{ data: accs }, { data: unitRows }, { data: svcs }] = await Promise.all([
                    accIds.length ? supabaseAdmin.from("accessories").select("id, name").in("id", accIds) : Promise.resolve({ data: [] as any[] }),
                    unitIds.length ? supabaseAdmin.from("accessory_units").select("id, serial_number").in("id", unitIds) : Promise.resolve({ data: [] as any[] }),
                    serviceIds.length ? supabaseAdmin.from("service_orders").select("id, nama").in("id", serviceIds) : Promise.resolve({ data: [] as any[] }),
                ]);
                const accNameMap = new Map((accs ?? []).map((a: any) => [a.id, a.name]));
                const unitSnMap = new Map((unitRows ?? []).map((u: any) => [u.id, u.serial_number]));
                const svcNameMap = new Map((svcs ?? []).map((s: any) => [s.id, s.nama]));

                serviceRows = svcOutflows.map((o: any) => ({
                    id: o.id,
                    outflow_type: "SERVICE",
                    person_name: svcNameMap.get(o.service_id) ?? "—",
                    item_kind: "ACCESSORY",
                    item_ref_id: o.accessory_id,
                    item_name: accNameMap.get(o.accessory_id) ?? "Aksesoris",
                    purpose: o.notes ?? "Sparepart service",
                    nominal: null,
                    is_audited: Boolean(o.is_audited),
                    audited_by: o.audited_by ?? null,
                    audited_at: o.audited_at ?? null,
                    is_restored: false,
                    restored_by: null,
                    restored_at: null,
                    created_by_name: null,
                    created_by_role: null,
                    created_at: o.created_at,
                    status: o.status,
                    serial_number: unitSnMap.get(o.unit_id) ?? null,
                    read_only: true, // dikelola dari halaman Servis → tidak diaudit/restore dari sini
                }));
            }
        }

        const combined = [...manualRows, ...transaksiRows, ...transaksiLaptopRows, ...serviceRows].sort(
            (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );

        return NextResponse.json({ success: true, data: combined });
    } catch (err) {
        console.error("[item-outflows][GET]", err);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}

// ── POST — Kebutuhan / Lain-lain: 1..N aksesoris keluar dalam sekali submit ──
// ✅ MULTI-AKSESORIS: terima body.accessories[] (array), tetap kompatibel
// dengan payload lama (field tunggal accessory_id dkk). Satu unit = satu row
// item_outflows, jadi audit & restore per-unit tetap jalan seperti biasa.
interface AccItemInput {
    accessory_id: string;
    accessory_unit_id: string;
    accessory_name: string;
    accessory_sn: string | null;
}

async function postHandler(req: NextRequest, _ctx: unknown, user: AuthUser) {
    try {
        const effectiveRoles = expandRolesWithParents(user.roles ?? [user.role]);
        const hasStaticAccess = effectiveRoles.some(r => (ITEM_OUTFLOW_ROLES as string[]).includes(r));
        if (!hasStaticAccess) {
            const dyn = await checkDynamicPageAccess(effectiveRoles, "/dashboard/data-barang", "create");
            if (!dyn.allowed) {
                return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
            }
        }

        const body = await req.json();

        // ── Normalisasi payload: MULTI (accessories[]) atau format lama (1 item) ──
        const rawItems: any[] =
            Array.isArray(body.accessories) && body.accessories.length > 0
                ? body.accessories
                : [{
                    accessory_id: body.accessory_id,
                    accessory_unit_id: body.accessory_unit_id,
                    accessory_name: body.accessory_name,
                    accessory_sn: body.accessory_sn,
                }];

        const accItems: AccItemInput[] = rawItems.map((it: any) => ({
            accessory_id: it?.accessory_id ?? "",
            accessory_unit_id: it?.accessory_unit_id ?? "",
            accessory_name: String(it?.accessory_name ?? "").trim(),
            accessory_sn: it?.accessory_sn ? String(it.accessory_sn).trim() : null,
        }));

        if (accItems.some(it => !it.accessory_unit_id || !it.accessory_id)) {
            return NextResponse.json({ success: false, message: "Unit aksesoris (SN) wajib dipilih" }, { status: 400 });
        }
        // Anti duplikat: 1 unit tidak boleh muncul 2x dalam satu request
        if (new Set(accItems.map(it => it.accessory_unit_id)).size !== accItems.length) {
            return NextResponse.json({ success: false, message: "Ada SN aksesoris yang dipilih lebih dari sekali" }, { status: 400 });
        }

        const laptop_id = body.laptop_id || null;
        const laptop_unit_id = body.laptop_unit_id || null;
        const laptop_name = String(body.laptop_name ?? "").trim();
        const laptop_sn = body.laptop_sn ? String(body.laptop_sn).trim() : null;

        const outflowMode = body.outflow_type === "LAIN" ? "LAIN" : "KEBUTUHAN";

        // ── Validasi ringan DULU, sebelum klaim unit apa pun (biar tidak perlu
        //    kompensasi hanya karena salah input form) ──
        const keterangan = String(body.keterangan ?? body.purpose ?? "").trim();
        if (outflowMode === "LAIN" && !keterangan) {
            return NextResponse.json({ success: false, message: "Keterangan wajib diisi" }, { status: 400 });
        }

        // KEBUTUHAN: validasi laptop tujuan (harus aktif) — sama seperti versi lama.
        // sparepart_cost ikut di-select karena field INI yang nanti ditambah,
        // bukan purchase_price (purchase_price = modal dasar, TIDAK berubah).
        // ✅ FIX TS: hasil validasi disimpan sebagai angka biasa (bukan object
        // nullable), supaya tidak ada error "possibly null" di bawah.
        let lapOldSparepartCost = 0;
        let lapPurchasePrice: number | null = null;
        if (outflowMode === "KEBUTUHAN") {
            if (!laptop_unit_id || !laptop_id) {
                return NextResponse.json({ success: false, message: "Unit laptop tujuan (SN) wajib dipilih" }, { status: 400 });
            }
            const { data: lapData } = await supabaseAdmin
                .from("laptop_units")
                .select("id, status, purchase_price, sparepart_cost")
                .eq("id", laptop_unit_id)
                .single();
            const lap: any = lapData;
            if (!lap || lap.status === "SOLD" || lap.status === "KELUAR") {
                return NextResponse.json({ success: false, message: "Unit laptop tujuan tidak valid / sudah keluar" }, { status: 400 });
            }
            lapOldSparepartCost = Math.round(Number(lap.sparepart_cost ?? 0));
            lapPurchasePrice = lap.purchase_price != null ? Number(lap.purchase_price) : null;
        }

        // ── Helper kompensasi: lepas kembali unit yang terlanjur diklaim ──
        const releaseClaims = async (items: AccItemInput[]) => {
            for (const it of items) {
                await supabaseAdmin
                    .from("accessory_units")
                    .update({ status: "TERSEDIA" })
                    .eq("id", it.accessory_unit_id)
                    .eq("status", "KELUAR");
            }
            for (const accId of [...new Set(items.map(i => i.accessory_id))]) {
                await recalcAccessoryParentStock(supabaseAdmin, accId);
            }
        };

        // ── KLAIM semua unit SECARA ATOMIK per-unit (anti double-give) ──
        // Pola sama dgn versi lama: UPDATE status=KELUAR dengan guard TERSEDIA.
        // Kalau satu unit gagal di tengah → semua klaim sebelumnya dilepas.
        const claimedSoFar: AccItemInput[] = [];
        const modalMap = new Map<string, number>(); // accessory_unit_id → modal
        for (const it of accItems) {
            const { data: claimed } = await supabaseAdmin
                .from("accessory_units")
                .update({ status: "KELUAR" })
                .eq("id", it.accessory_unit_id)
                .eq("status", "TERSEDIA")
                .select("id, buy_price")
                .maybeSingle();
            if (!claimed) {
                await releaseClaims(claimedSoFar);
                return NextResponse.json(
                    { success: false, message: `Unit ${it.accessory_name || "Aksesoris"} - ${it.accessory_sn ?? "—"} sudah tidak tersedia / sudah diambil` },
                    { status: 400 }
                );
            }
            claimedSoFar.push(it);
            modalMap.set(it.accessory_unit_id, Math.round(Number((claimed as any).buy_price ?? 0)));
        }
        // Recalc stok induk sekali per accessory_id unik (lebih hemat query)
        for (const accId of [...new Set(accItems.map(i => i.accessory_id))]) {
            await recalcAccessoryParentStock(supabaseAdmin, accId);
        }

        // ── Fallback modal 0 → ambil buy_price induk (sama seperti versi lama) ──
        const zeroUnits = accItems.filter(it => (modalMap.get(it.accessory_unit_id) ?? 0) <= 0);
        if (zeroUnits.length > 0) {
            const zeroAccIds = [...new Set(zeroUnits.map(it => it.accessory_id))];
            const { data: parents } = await supabaseAdmin
                .from("accessories")
                .select("id, buy_price")
                .in("id", zeroAccIds);
            const parentMap = new Map((parents ?? []).map((p: any) => [p.id, Math.round(Number(p.buy_price ?? 0))]));
            for (const it of zeroUnits) {
                modalMap.set(it.accessory_unit_id, parentMap.get(it.accessory_id) ?? 0);
            }
        }

        // ── Insert item_outflows: SATU ROW per unit aksesoris ──
        const rowsToInsert: any[] = accItems.map(it => {
            const modal = modalMap.get(it.accessory_unit_id) ?? 0;
            const base = {
                person_name: user.name,
                item_kind: "ACCESSORY",
                item_ref_id: it.accessory_id,
                item_name: it.accessory_name || "Aksesoris",
                unit_id: it.accessory_unit_id,
                serial_number: it.accessory_sn,
                nominal: modal,
                created_by: user.id,
                created_by_name: user.name,
                created_by_role: user.role,
            };
            return outflowMode === "LAIN"
                ? {
                    ...base,
                    outflow_type: "LAIN",
                    purpose: `${it.accessory_name || "Aksesoris"} - ${it.accessory_sn ?? "—"} · ${keterangan}`,
                }
                : {
                    ...base,
                    outflow_type: "KEBUTUHAN",
                    purpose: `${it.accessory_name || "Aksesoris"} - ${it.accessory_sn ?? "—"} · Pindah ke ${laptop_name || "Laptop"} - ${laptop_sn ?? "—"}`,
                    dest_unit_id: laptop_unit_id,
                    dest_serial_number: laptop_sn,
                    dest_item_name: laptop_name || "Laptop",
                    dest_laptop_id: laptop_id,
                };
        });

        const { data: insertedRows, error: insErr } = await supabase
            .from("item_outflows")
            .insert(rowsToInsert)
            .select();

        if (insErr || !insertedRows) {
            // Insert gagal setelah klaim → balikin SEMUA unit (kompensasi).
            await releaseClaims(accItems);
            return NextResponse.json({ success: false, message: insErr?.message ?? "Gagal menyimpan" }, { status: 400 });
        }

        // ── KEBUTUHAN: sparepart_cost laptop += TOTAL modal semua unit ──
        if (outflowMode === "KEBUTUHAN" && laptop_unit_id) {
            const totalModal = accItems.reduce((s, it) => s + (modalMap.get(it.accessory_unit_id) ?? 0), 0);
            const newSparepartCost = lapOldSparepartCost + totalModal;

            console.log("[item-outflows][POST] Update sparepart_cost laptop (multi):", {
                laptop_unit_id,
                laptop_sn,
                jumlah_aksesoris: accItems.length,
                total_modal: totalModal,
                purchase_price_tetap: lapPurchasePrice,
                old_sparepart_cost: lapOldSparepartCost,
                expected_new_sparepart_cost: newSparepartCost,
            });

            const { data: updatedUnit, error: updateErr } = await supabaseAdmin
                .from("laptop_units")
                .update({ sparepart_cost: newSparepartCost })
                .eq("id", laptop_unit_id)
                .select("id, sparepart_cost, purchase_price")
                .single();

            if (updateErr || !updatedUnit) {
                console.error("[item-outflows][POST] ❌ GAGAL update sparepart_cost laptop:", {
                    laptop_unit_id,
                    expected_new_sparepart_cost: newSparepartCost,
                    error: updateErr?.message,
                });
                // Rollback penuh: hapus semua outflow barusan + balikin semua unit
                await supabaseAdmin.from("item_outflows").delete().in("id", (insertedRows as any[]).map((r: any) => r.id));
                await releaseClaims(accItems);
                return NextResponse.json(
                    { success: false, message: `Gagal update biaya sparepart laptop: ${updateErr?.message ?? "unknown"}` },
                    { status: 500 }
                );
            }
        }

        // Jurnal TIDAK dibuat instan di sini — tiap row Kebutuhan muncul sebagai
        // draft PENDING di Jurnal Umum (buildItemOutflowKebutuhanDrafts) per unit.

        // ── Activity log per row ──
        for (const row of insertedRows as any[]) {
            await logActivity({
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: "CREATE",
                entity: "item_outflow",
                entityId: row.id,
                entityLabel: row.purpose,
                afterData: row,
            });
        }

        return NextResponse.json({ success: true, data: insertedRows });
    } catch (err) {
        console.error("[item-outflows][POST]", err);
        return NextResponse.json({ success: false, message: "Terjadi kesalahan server" }, { status: 500 });
    }
}

export const GET = withAuth(getHandler, ITEM_OUTFLOW_ROLES);
export const POST = withAuth(postHandler);