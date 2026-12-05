import type Anthropic from "@anthropic-ai/sdk";
import { supabase } from "@/services/supabase";

export const cariLaptopTool: Anthropic.Tool = {
  name: "cari_laptop",
  description:
    "Cari laptop SIAP JUAL beserta harga & stok dari katalog Solit 03. " +
    "WAJIB dipanggil sebelum menyebut harga, spesifikasi, atau ketersediaan. " +
    "Pakai min_harga/max_harga kalau customer menyebut budget.",
  input_schema: {
    type: "object",
    properties: {
      keyword:   { type: "string", description: "nama/merk laptop dicari, mis. 'Thinkpad X1' atau 'Lenovo'. Kosongkan kalau minta daftar umum." },
      min_harga: { type: "number", description: "batas bawah budget (rupiah), opsional" },
      max_harga: { type: "number", description: "batas atas budget (rupiah), opsional" },
    },
    required: [],
  },
};

export const butuhManusiaTool: Anthropic.Tool = {
  name: "butuh_manusia",
  description:
    "Panggil ini kalau customer menawar/minta diskon/harga nego, minta bicara dengan orang/CS, " +
    "komplain, tanya garansi/retur, atau hal di luar info produk yang tidak bisa dijawab dari katalog. " +
    "Jangan mencoba menjawabnya sendiri.",
  input_schema: {
    type: "object",
    properties: {
      alasan: { type: "string", description: "alasan singkat kenapa perlu dioper ke manusia" },
    },
    required: ["alasan"],
  },
};

type CariLaptopInput = {
  keyword?: string;
  min_harga?: number;
  max_harga?: number;
};

export async function runCariLaptop(input: CariLaptopInput) {
  let query = supabase
    .from("v_produk_siap_jual")
    .select("laptop_name, brand, cpu, ram, storage, gpu, display, condition_note, price, stock")
    .order("price", { ascending: true })
    .limit(10);

  const kw = input.keyword?.replace(/[,()%]/g, " ").trim();
  if (kw) query = query.or(`laptop_name.ilike.%${kw}%,brand.ilike.%${kw}%`);
  if (typeof input.min_harga === "number") query = query.gte("price", input.min_harga);
  if (typeof input.max_harga === "number") query = query.lte("price", input.max_harga);

  const { data, error } = await query;

  if (error)                 return { ok: false, message: "Gagal ambil data laptop.", items: [] };
  if (!data || !data.length) return { ok: true,  message: "Tidak ada laptop siap jual yang cocok.", items: [] };
  return { ok: true, items: data };
}