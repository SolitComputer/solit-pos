// Isometric office layout for Animasi Tracking.
// World: flat 2D plane (~760×580 world-pixels). NPC logic (npc.ts) uses these coords.
// Rendering projects world coords to isometric screen via worldToScreen().

// ── Canvas ──
export const CANVAS_W = 1200;
export const CANVAS_H = 680;

// ── Isometric projection (2:1 ratio) ──
const IX = 0.60;
const IY = 0.30;
const OX = 540;
const OY = 65;

export function worldToScreen(wx: number, wy: number): { sx: number; sy: number } {
  return { sx: (wx - wy) * IX + OX, sy: (wx + wy) * IY + OY };
}

export const WALL_H = 22;
export const TILE_SIZE = 50;

// ── Rooms ──
export type Room = {
  x: number; y: number; w: number; h: number;
  label: string; active: boolean;
};

export const ROOMS: Room[] = [
  { x: 25,  y: 25,  w: 220, h: 155, label: "Penyedia Barang", active: true },
  { x: 275, y: 25,  w: 210, h: 155, label: "Sales",           active: false },
  { x: 515, y: 25,  w: 230, h: 155, label: "Marketing",       active: false },
  { x: 25,  y: 210, w: 220, h: 155, label: "Konten",          active: false },
  { x: 275, y: 210, w: 210, h: 155, label: "Service",         active: false },
  { x: 515, y: 210, w: 230, h: 155, label: "Gudang",          active: false },
];

// ── Lounge & Pool ──
export const LOUNGE = { x: 25, y: 395, w: 460, h: 175 };
export const POOL   = { x: 510, y: 395, w: 235, h: 175 };

// ── NPC bounds ──
export const FLOOR = { minX: 30, maxX: 740, minY: 30, maxY: 565 };

// ── Penyedia Barang furniture (world coords) ──
export const DESK = { x: 70, y: 70, w: 100, h: 40 };
export const RACK = { x: 190, y: 50, w: 45, h: 90 };

// ── NPC work targets ──
export const DESK_SPOT = { x: 115, y: 155 };
export const RACK_SPOT = { x: 210, y: 155 };
