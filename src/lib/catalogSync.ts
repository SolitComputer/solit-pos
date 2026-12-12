import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getKatalogClient } from "@/services/supabaseKatalog";
import { DRIVE_BUCKET } from "@/lib/drive";

const KATALOG_BUCKET = "products";
const MAX_FOTO = 8;

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

// brand → id di katalog (cari by slug, bikin kalau belum ada)
async function ensureBrand(brandName: string | null): Promise<number | null> {
  const nm = (brandName ?? "").trim();
  if (!nm) return null;
  const supabaseKatalog = getKatalogClient();
  const slug = slugify(nm);
  const { data: found } = await supabaseKatalog.from("brands").select("id").eq("slug", slug).maybeSingle();
  if (found?.id) return found.id as number;
  const { data: created } = await supabaseKatalog.from("brands").insert({ name: nm, slug }).select("id").maybeSingle();
  return (created?.id as number) ?? null;
}

// slug kategori → id[]
async function resolveCategoryIds(slugs: string[]): Promise<number[]> {
  if (!slugs.length) return [];
  const supabaseKatalog = getKatalogClient();
  const { data } = await supabaseKatalog.from("categories").select("id, slug").in("slug", slugs);
  return (data ?? []).map((c: any) => c.id as number);
}

// ambil foto dari channel "Mentahan Bahan Posting" → upload ke bucket katalog → public URL[]
async function uploadCampaignPhotos(campaignId: string, laptopId: string): Promise<string[]> {
  const supabaseKatalog = getKatalogClient();
  const { data: channels } = await supabaseAdmin
    .from("drive_folders").select("id, name").eq("parent_id", campaignId).is("deleted_at", null);
  const mentahan = (channels ?? []).find((c: any) => String(c.name ?? "").toLowerCase().includes("mentahan"));
  if (!mentahan) return [];

  const { data: files } = await supabaseAdmin
    .from("drive_files")
    .select("id, name, storage_path, mime_type, kind, created_at")
    .eq("folder_id", mentahan.id).eq("kind", "file").is("deleted_at", null)
    .order("created_at", { ascending: true });

  const imgs = (files ?? []).filter((f: any) => f.storage_path && String(f.mime_type ?? "").startsWith("image/"));

  const urls: string[] = [];
  for (const f of imgs.slice(0, MAX_FOTO)) {
    try {
      const dl = await supabaseAdmin.storage.from(DRIVE_BUCKET).download(f.storage_path);
      if (dl.error || !dl.data) continue;
      const buf = Buffer.from(await dl.data.arrayBuffer());
      const ext = (String(f.name).split(".").pop() || "jpg").toLowerCase();
      const dest = `pos/${laptopId}/${f.id}.${ext}`;
      const up = await supabaseKatalog.storage.from(KATALOG_BUCKET)
        .upload(dest, buf, { contentType: f.mime_type || "image/jpeg", upsert: true });
      if (up.error) { console.error("[katalog] upload foto:", up.error.message); continue; }
      const { data: pub } = supabaseKatalog.storage.from(KATALOG_BUCKET).getPublicUrl(dest);
      if (pub?.publicUrl) urls.push(pub.publicUrl);
    } catch (e) { console.error("[katalog] foto error:", e); }
  }
  return urls;
}

// PUBLISH: campaign folder (chain[0]) → produk di solit03
export async function publishCampaignToCatalog(campaignId: string): Promise<void> {
  const supabaseKatalog = getKatalogClient();
  const { data: camp } = await supabaseAdmin
    .from("drive_folders").select("id, name, linked_laptop_id, catalog_categories")
    .eq("id", campaignId).maybeSingle();
  console.log("[katalog] publish start:", { campaignId, linked: camp?.linked_laptop_id, cats: camp?.catalog_categories });
  if (!camp?.linked_laptop_id) { console.log("[katalog] SKIP: folder belum di-link ke barang"); return; }

  const { data: lap } = await supabaseAdmin
    .from("laptops").select("id, laptop_name, brand, cpu, ram, storage, gpu, display, grade")
    .eq("id", camp.linked_laptop_id).maybeSingle();
  if (!lap) { console.log("[katalog] SKIP: model nggak ketemu di tabel laptops", camp.linked_laptop_id); return; }

  const { data: units } = await supabaseAdmin
    .from("laptop_units").select("official_price")
    .eq("laptop_id", camp.linked_laptop_id).eq("status", "SIAP_JUAL");
  const unitArr = (units ?? []) as { official_price: number | null }[];
  const stock = unitArr.length;
  const prices = unitArr.map((u) => Number(u.official_price) || 0).filter((p) => p > 0);
  const price = prices.length ? Math.min(...prices) : 0;

  const brandId = await ensureBrand(lap.brand);
  const catIds = await resolveCategoryIds((camp.catalog_categories as string[]) ?? []);
  const photoUrls = await uploadCampaignPhotos(camp.id, String(camp.linked_laptop_id));

  const posRef = String(camp.linked_laptop_id);
  const name = String(lap.laptop_name ?? "Laptop");
  const shortDesc = [lap.cpu, lap.ram, lap.storage].filter(Boolean).join(" · ") || null;

  const { data: prod, error: upErr } = await supabaseKatalog.from("products").upsert({
    pos_ref: posRef,
    name,
    slug: `${slugify(name)}-${posRef.slice(0, 8)}`,
    price,
    normal_price: price,
    stock,
    condition: lap.grade ? `Grade ${lap.grade}` : null,
    short_description: shortDesc,
    brand_id: brandId,
    category_id: catIds[0] ?? null,   // kategori utama (kompat kode lama)
    thumbnail: photoUrls[0] ?? null,
    is_best_seller: false,
    is_promo: false,
  }, { onConflict: "pos_ref" }).select("id").single();
  if (upErr) throw new Error("upsert product: " + upErr.message);
  const productId = prod.id as number;
  console.log("[katalog] ✅ produk ke-upsert:", { productId, name, price, stock, foto: photoUrls.length, catIds });

  // specs (replace)
  await supabaseKatalog.from("product_specs").delete().eq("product_id", productId);
  await supabaseKatalog.from("product_specs").insert({
    product_id: productId,
    processor: lap.cpu ?? null, ram: lap.ram ?? null, storage: lap.storage ?? null,
    gpu: lap.gpu ?? null, display: lap.display ?? null, system_os: null,
  });

  // images (replace)
  await supabaseKatalog.from("product_images").delete().eq("product_id", productId);
  if (photoUrls.length) {
    await supabaseKatalog.from("product_images").insert(
      photoUrls.map((url, i) => ({ product_id: productId, image_url: url, is_thumbnail: i === 0 }))
    );
  }

  // categories (replace, multi)
  await supabaseKatalog.from("product_categories").delete().eq("product_id", productId);
  if (catIds.length) {
    await supabaseKatalog.from("product_categories").insert(
      catIds.map((cid) => ({ product_id: productId, category_id: cid }))
    );
  }
}

// UNPUBLISH: hapus produk by pos_ref (model id)
export async function unpublishCampaignFromCatalog(campaignId: string): Promise<void> {
  const supabaseKatalog = getKatalogClient();
  const { data: camp } = await supabaseAdmin
    .from("drive_folders").select("linked_laptop_id").eq("id", campaignId).maybeSingle();
  const posRef = camp?.linked_laptop_id ? String(camp.linked_laptop_id) : null;
  if (!posRef) return;

  const { data: prod } = await supabaseKatalog.from("products").select("id").eq("pos_ref", posRef).maybeSingle();
  if (!prod?.id) return;
  const pid = prod.id;
  await supabaseKatalog.from("product_specs").delete().eq("product_id", pid);
  await supabaseKatalog.from("product_images").delete().eq("product_id", pid);
  await supabaseKatalog.from("product_categories").delete().eq("product_id", pid);
  await supabaseKatalog.from("products").delete().eq("id", pid);
}