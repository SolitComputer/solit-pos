// Isometric 2.5D pixel-art renderer for Animasi Tracking.
// Static elements → offscreen canvas (drawStaticScene).
// Dynamic elements → per-frame (drawPoolRipples, drawNpc, particles).

import {
  type Room, ROOMS, LOUNGE, POOL, DESK, RACK,
  CANVAS_W, CANVAS_H, WALL_H, TILE_SIZE,
  worldToScreen,
} from "./officeLayout";
import { type Npc, npcLabel } from "./npc";

type Ctx = CanvasRenderingContext2D;

// ═══════════════════════════════════════════════════════════════════════════════
// PALETTE — warm, cohesive cozy-office-sim
// ═══════════════════════════════════════════════════════════════════════════════
const P = {
  floorA: "#D4CAB6", floorB: "#CCBFAA",
  activeA: "#EDE4CE", activeB: "#E5DCBF",
  loungeA: "#C8DDB8", loungeB: "#C0D5AE",

  wallFaceR: "#C2B8A2", wallFaceL: "#B0A690", wallCap: "#D8D0BC",
  wallActiveR: "#E0D4AE", wallActiveL: "#D0C496", wallActiveCap: "#EDE4C8",

  woodT: "#B08050", woodL: "#7A5828", woodR: "#906838",
  rackT: "#A07040", rackL: "#704C24", rackR: "#885C30",

  chairT: "#5A6E8C", chairL: "#4A5E7C", chairR: "#526882",
  sofaT: "#7C8AA0", sofaL: "#5A6880", sofaR: "#6A7890",
  sofaBackT: "#6E7C92", sofaBackL: "#505E72", sofaBackR: "#5E6C82",

  potT: "#B07040", potL: "#804820", potR: "#905830",
  leafA: "#7CC462", leafB: "#5A9640",

  poolT: "#60C8D4", poolL: "#38A0AC", poolR: "#48B0BC",
  poolWave: "rgba(255,255,255,0.30)",

  monitorFrame: "#4A4A52", monitorScreen: "#88CCF8",
  coffeeBody: "#707070", coffeeBodyL: "#5A5A5A", coffeeBodyR: "#646464",

  uniform: "#E8B84D", uniformDk: "#C89830",
  skin: "#F2C79A", hair: "#2F2A22", pants: "#4A4845", shoe: "#3A3530",

  dimOverlay: "rgba(200,195,185,0.55)",
  labelBg: "rgba(255,255,255,0.90)",
  badgeRed: "#E0532B",

  platL: "#A89E88", platR: "#B8AE98",

  boxColors: ["#D98C45", "#5B86C4", "#6FAE5A", "#C96F6F", "#D4A84E", "#7B6EC4"],
};

// ═══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function isoDiamond(ctx: Ctx, wx: number, wy: number, ww: number, wh: number, color: string) {
  const a = worldToScreen(wx, wy);
  const b = worldToScreen(wx + ww, wy);
  const c = worldToScreen(wx + ww, wy + wh);
  const d = worldToScreen(wx, wy + wh);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(d.sx, d.sy);
  ctx.closePath();
  ctx.fill();
}

function isoBox(
  ctx: Ctx,
  wx: number, wy: number, ww: number, wh: number,
  h: number,
  top: string, left: string, right: string,
  outline = false,
) {
  const a = worldToScreen(wx, wy);
  const b = worldToScreen(wx + ww, wy);
  const c = worldToScreen(wx + ww, wy + wh);
  const d = worldToScreen(wx, wy + wh);

  // Right face (east, B→C)
  ctx.fillStyle = right;
  ctx.beginPath();
  ctx.moveTo(b.sx, b.sy); ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(c.sx, c.sy - h); ctx.lineTo(b.sx, b.sy - h);
  ctx.closePath(); ctx.fill();

  // Left face (south, D→C)
  ctx.fillStyle = left;
  ctx.beginPath();
  ctx.moveTo(d.sx, d.sy); ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(c.sx, c.sy - h); ctx.lineTo(d.sx, d.sy - h);
  ctx.closePath(); ctx.fill();

  // Top face
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy - h); ctx.lineTo(b.sx, b.sy - h);
  ctx.lineTo(c.sx, c.sy - h); ctx.lineTo(d.sx, d.sy - h);
  ctx.closePath(); ctx.fill();

  if (outline) {
    ctx.strokeStyle = "rgba(0,0,0,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy - h); ctx.lineTo(b.sx, b.sy - h);
    ctx.lineTo(c.sx, c.sy - h); ctx.lineTo(d.sx, d.sy - h);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c.sx, c.sy); ctx.lineTo(c.sx, c.sy - h); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b.sx, b.sy); ctx.lineTo(b.sx, b.sy - h); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(d.sx, d.sy); ctx.lineTo(d.sx, d.sy - h); ctx.stroke();
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// BACKGROUND + BUILDING PLATFORM
// ═══════════════════════════════════════════════════════════════════════════════

function drawBackground(ctx: Ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  grad.addColorStop(0, "#E0DCD4");
  grad.addColorStop(1, "#D2CEC6");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

function drawBuildingPlatform(ctx: Ctx) {
  const bx = 15, by = 15, bw = 740, bh = 560;
  const h = 6;
  const b = worldToScreen(bx + bw, by);
  const c = worldToScreen(bx + bw, by + bh);
  const d = worldToScreen(bx, by + bh);

  ctx.fillStyle = P.platR;
  ctx.beginPath();
  ctx.moveTo(b.sx, b.sy); ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(c.sx, c.sy + h); ctx.lineTo(b.sx, b.sy + h);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle = P.platL;
  ctx.beginPath();
  ctx.moveTo(d.sx, d.sy); ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(c.sx, c.sy + h); ctx.lineTo(d.sx, d.sy + h);
  ctx.closePath(); ctx.fill();
}

// ═══════════════════════════════════════════════════════════════════════════════
// FLOOR TILES
// ═══════════════════════════════════════════════════════════════════════════════

function drawFloorTiles(ctx: Ctx, wx: number, wy: number, ww: number, wh: number, cA: string, cB: string) {
  const cols = Math.ceil(ww / TILE_SIZE);
  const rows = Math.ceil(wh / TILE_SIZE);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tx = wx + c * TILE_SIZE;
      const ty = wy + r * TILE_SIZE;
      const tw = Math.min(TILE_SIZE, wx + ww - tx);
      const th = Math.min(TILE_SIZE, wy + wh - ty);
      if (tw > 0 && th > 0) {
        isoDiamond(ctx, tx, ty, tw, th, (c + r) % 2 === 0 ? cA : cB);
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROOM WALLS
// ═══════════════════════════════════════════════════════════════════════════════

function drawRoomWalls(ctx: Ctx, room: Room) {
  const h = WALL_H;
  const act = room.active;

  // Right-back wall (north edge, runs +X at y=room.y)
  const rb1 = worldToScreen(room.x, room.y);
  const rb2 = worldToScreen(room.x + room.w, room.y);
  ctx.fillStyle = act ? P.wallActiveR : P.wallFaceR;
  ctx.beginPath();
  ctx.moveTo(rb1.sx, rb1.sy); ctx.lineTo(rb2.sx, rb2.sy);
  ctx.lineTo(rb2.sx, rb2.sy - h); ctx.lineTo(rb1.sx, rb1.sy - h);
  ctx.closePath(); ctx.fill();

  // Left-back wall (west edge, runs +Y at x=room.x)
  const lb2 = worldToScreen(room.x, room.y + room.h);
  ctx.fillStyle = act ? P.wallActiveL : P.wallFaceL;
  ctx.beginPath();
  ctx.moveTo(rb1.sx, rb1.sy); ctx.lineTo(lb2.sx, lb2.sy);
  ctx.lineTo(lb2.sx, lb2.sy - h); ctx.lineTo(rb1.sx, rb1.sy - h);
  ctx.closePath(); ctx.fill();

  // Wall caps
  ctx.strokeStyle = act ? P.wallActiveCap : P.wallCap;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(rb1.sx, rb1.sy - h); ctx.lineTo(rb2.sx, rb2.sy - h); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(rb1.sx, rb1.sy - h); ctx.lineTo(lb2.sx, lb2.sy - h); ctx.stroke();

  // Thin outline at floor edge (front edges of room, very subtle)
  ctx.strokeStyle = "rgba(0,0,0,0.06)";
  ctx.lineWidth = 1;
  const c = worldToScreen(room.x + room.w, room.y + room.h);
  ctx.beginPath(); ctx.moveTo(rb2.sx, rb2.sy); ctx.lineTo(c.sx, c.sy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(lb2.sx, lb2.sy); ctx.lineTo(c.sx, c.sy); ctx.stroke();
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROOM LABELS
// ═══════════════════════════════════════════════════════════════════════════════

function drawRoomLabel(ctx: Ctx, room: Room) {
  const cx = room.x + room.w / 2;
  const cy = room.y + room.h * 0.35;
  const pos = worldToScreen(cx, cy);
  const ly = pos.sy - WALL_H - 6;

  ctx.font = "bold 11px 'Inter', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.shadowColor = "rgba(0,0,0,0.10)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;

  if (room.active) {
    const tw = ctx.measureText(room.label).width + 18;
    ctx.fillStyle = P.labelBg;
    roundRect(ctx, pos.sx - tw / 2, ly - 10, tw, 20, 10);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "#8A6400";
    ctx.fillText(room.label, pos.sx, ly);
  } else {
    const tw = ctx.measureText(room.label).width + 18;
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    roundRect(ctx, pos.sx - tw / 2, ly - 10, tw, 32, 10);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "#8A8580";
    ctx.fillText(room.label, pos.sx, ly);
    ctx.font = "600 9px system-ui, sans-serif";
    ctx.fillStyle = "#B0A898";
    ctx.fillText("segera", pos.sx, ly + 14);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// FURNITURE
// ═══════════════════════════════════════════════════════════════════════════════

function drawDesk(ctx: Ctx) {
  isoBox(ctx, DESK.x, DESK.y, DESK.w, DESK.h, 14, P.woodT, P.woodL, P.woodR, true);

  // Monitor on desk
  const mx = DESK.x + 40, my = DESK.y + 15;
  const mPos = worldToScreen(mx, my);
  const surfY = mPos.sy - 14;

  // Stand
  ctx.fillStyle = "#666";
  ctx.fillRect(mPos.sx - 2, surfY - 4, 4, 4);
  // Frame
  const sw = 18, sh = 13;
  const scrX = mPos.sx - sw / 2, scrY = surfY - 4 - sh;
  ctx.fillStyle = P.monitorFrame;
  roundRect(ctx, scrX - 2, scrY - 2, sw + 4, sh + 4, 2);
  ctx.fill();
  // Screen
  ctx.fillStyle = P.monitorScreen;
  ctx.fillRect(scrX, scrY, sw, sh);
  // Fake text lines
  ctx.fillStyle = "rgba(255,255,255,0.3)";
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(scrX + 3, scrY + 3 + i * 4, sw - 6 - i * 3, 1.5);
  }

  // Keyboard
  const kx = DESK.x + 35, ky = DESK.y + 25;
  isoBox(ctx, kx, ky, 30, 12, 2, "#555", "#444", "#4A4A4A");

  // Papers
  const ppx = DESK.x + 75, ppy = DESK.y + 10;
  isoDiamond(ctx, ppx, ppy, 18, 14, "#FAFAFA");
  isoDiamond(ctx, ppx + 2, ppy + 2, 14, 10, "#F0F0F0");
}

function drawRack(ctx: Ctx) {
  const { x, y, w, h } = RACK;
  const rh = 32;

  isoBox(ctx, x, y, w, h, rh, P.rackT, P.rackL, P.rackR, true);

  // Boxes on right face (east face B→C)
  const b = worldToScreen(x + w, y);
  const c = worldToScreen(x + w, y + h);

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const t = (col + 0.3) / 2.2;
      const fy = (row + 0.5) / 3.3;
      const fx = b.sx + (c.sx - b.sx) * t;
      const baseY = b.sy + (c.sy - b.sy) * t;
      const faceY = baseY - rh + rh * fy;

      ctx.fillStyle = P.boxColors[(row * 2 + col) % P.boxColors.length];
      ctx.fillRect(fx - 4, faceY - 4, 8, 7);
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.lineWidth = 0.5;
      ctx.strokeRect(fx - 4, faceY - 4, 8, 7);
    }
  }

  // Shelf lines
  ctx.strokeStyle = "rgba(0,0,0,0.12)";
  ctx.lineWidth = 1;
  for (let i = 1; i <= 2; i++) {
    const sh = rh * i / 3;
    ctx.beginPath();
    ctx.moveTo(b.sx, b.sy - sh);
    ctx.lineTo(c.sx, c.sy - sh);
    ctx.stroke();
  }
}

function drawChair(ctx: Ctx) {
  const cx = DESK.x + 50, cy = DESK.y + DESK.h + 20;
  isoBox(ctx, cx, cy, 18, 18, 7, P.chairT, P.chairL, P.chairR);
  isoBox(ctx, cx, cy, 18, 5, 18, P.chairL, P.chairL, P.chairR);
}

function drawPlant(ctx: Ctx, wx: number, wy: number) {
  isoBox(ctx, wx, wy, 14, 14, 10, P.potT, P.potL, P.potR);
  const pos = worldToScreen(wx + 7, wy + 7);
  const ly = pos.sy - 10 - 8;
  ctx.fillStyle = P.leafB;
  ctx.beginPath(); ctx.arc(pos.sx - 4, ly + 3, 7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(pos.sx + 5, ly + 2, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.leafA;
  ctx.beginPath(); ctx.arc(pos.sx, ly - 2, 8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(pos.sx + 1, ly + 4, 5, 0, Math.PI * 2); ctx.fill();
}

function drawSofa(ctx: Ctx, wx: number, wy: number, ww: number, wh: number) {
  isoBox(ctx, wx, wy, ww, wh, 8, P.sofaT, P.sofaL, P.sofaR);
  isoBox(ctx, wx, wy, ww, 6, 18, P.sofaBackT, P.sofaBackL, P.sofaBackR);
}

function drawCoffeeDispenser(ctx: Ctx, wx: number, wy: number) {
  isoBox(ctx, wx, wy, 14, 12, 24, P.coffeeBody, P.coffeeBodyL, P.coffeeBodyR, true);
  const pos = worldToScreen(wx + 7, wy + 12);
  ctx.fillStyle = "#E04030";
  ctx.beginPath(); ctx.arc(pos.sx, pos.sy - 14, 2.5, 0, Math.PI * 2); ctx.fill();
}

function drawCarpet(ctx: Ctx, wx: number, wy: number, ww: number, wh: number) {
  isoDiamond(ctx, wx, wy, ww, wh, "rgba(180,100,70,0.12)");
  // Subtle border
  const a = worldToScreen(wx, wy);
  const b = worldToScreen(wx + ww, wy);
  const c = worldToScreen(wx + ww, wy + wh);
  const d = worldToScreen(wx, wy + wh);
  ctx.strokeStyle = "rgba(160,90,60,0.15)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy);
  ctx.lineTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy);
  ctx.closePath(); ctx.stroke();
}

function drawSimpleDesk(ctx: Ctx, wx: number, wy: number) {
  isoBox(ctx, wx, wy, 60, 25, 10, P.woodT, P.woodL, P.woodR);
}

// ═══════════════════════════════════════════════════════════════════════════════
// POOL
// ═══════════════════════════════════════════════════════════════════════════════

function drawPoolBase(ctx: Ctx) {
  const { x, y, w, h } = POOL;
  const depth = 8;

  const a = worldToScreen(x, y);
  const b = worldToScreen(x + w, y);
  const c = worldToScreen(x + w, y + h);
  const d = worldToScreen(x, y + h);

  // Inside walls (front-facing edges going down)
  ctx.fillStyle = P.poolR;
  ctx.beginPath();
  ctx.moveTo(b.sx, b.sy); ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(c.sx, c.sy + depth); ctx.lineTo(b.sx, b.sy + depth);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle = P.poolL;
  ctx.beginPath();
  ctx.moveTo(d.sx, d.sy); ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(c.sx, c.sy + depth); ctx.lineTo(d.sx, d.sy + depth);
  ctx.closePath(); ctx.fill();

  // Water surface (shifted down into the pool)
  ctx.fillStyle = P.poolT;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy + depth); ctx.lineTo(b.sx, b.sy + depth);
  ctx.lineTo(c.sx, c.sy + depth); ctx.lineTo(d.sx, d.sy + depth);
  ctx.closePath(); ctx.fill();

  // Rim at floor level
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy);
  ctx.lineTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy);
  ctx.closePath(); ctx.stroke();

  // Ladder (top-right)
  const lx = b.sx - 8, ly = b.sy - 2;
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 2;
  ctx.strokeRect(lx, ly, 10, 12);
  ctx.beginPath(); ctx.moveTo(lx, ly + 4); ctx.lineTo(lx + 10, ly + 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(lx, ly + 8); ctx.lineTo(lx + 10, ly + 8); ctx.stroke();
}

export function drawPoolRipples(ctx: Ctx, frame: number) {
  const { x, y, w, h } = POOL;
  const depth = 8;

  const a = worldToScreen(x, y);
  const b = worldToScreen(x + w, y);
  const c = worldToScreen(x + w, y + h);
  const d = worldToScreen(x, y + h);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy + depth); ctx.lineTo(b.sx, b.sy + depth);
  ctx.lineTo(c.sx, c.sy + depth); ctx.lineTo(d.sx, d.sy + depth);
  ctx.closePath(); ctx.clip();

  ctx.strokeStyle = P.poolWave;
  ctx.lineWidth = 1.5;
  const minSx = Math.min(a.sx, b.sx, c.sx, d.sx) - 5;
  const maxSx = Math.max(a.sx, b.sx, c.sx, d.sx) + 5;
  const minSy = Math.min(a.sy, b.sy, c.sy, d.sy) + depth;
  const maxSy = Math.max(a.sy, b.sy, c.sy, d.sy) + depth;

  for (let i = 0; i < 5; i++) {
    const baseY = minSy + (maxSy - minSy) * (i + 0.5) / 5;
    ctx.beginPath();
    let started = false;
    for (let sx = minSx; sx <= maxSx; sx += 3) {
      const ripple = Math.sin(sx * 0.06 + frame * 0.04 + i * 1.8) * 2;
      if (!started) { ctx.moveTo(sx, baseY + ripple); started = true; }
      else ctx.lineTo(sx, baseY + ripple);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// ═══════════════════════════════════════════════════════════════════════════════
// LOUNGE SCENE
// ═══════════════════════════════════════════════════════════════════════════════

function drawLoungeScene(ctx: Ctx) {
  // Floor
  drawFloorTiles(ctx, LOUNGE.x, LOUNGE.y, LOUNGE.w, LOUNGE.h, P.loungeA, P.loungeB);

  // Sofas
  drawSofa(ctx, 60, 430, 80, 35);
  drawSofa(ctx, 180, 450, 80, 35);

  // Small table
  isoBox(ctx, 130, 475, 25, 25, 8, "#A08060", "#7A5A38", "#8A6A48");

  // Coffee dispenser
  drawCoffeeDispenser(ctx, 350, 420);

  // Plants
  drawPlant(ctx, 410, 440);
  drawPlant(ctx, 50, 520);

  // Carpet under sofas
  drawCarpet(ctx, 50, 425, 220, 100);
}

// ═══════════════════════════════════════════════════════════════════════════════
// NPC
// ═══════════════════════════════════════════════════════════════════════════════

function drawScreenLabel(ctx: Ctx, sx: number, sy: number, text: string, color: string) {
  ctx.font = "600 10px 'Inter', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(text).width + 12;
  ctx.fillStyle = P.labelBg;
  roundRect(ctx, sx - tw / 2, sy - 8, tw, 16, 8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, sx, sy + 1);
}

export function drawNpc(ctx: Ctx, npc: Npc, frame: number, workCount: number) {
  const pos = worldToScreen(npc.x, npc.y);
  const sx = pos.sx;
  const sy = pos.sy;
  const working = npc.mode === "working";
  const packBob = npc.work === "pack" ? Math.sin(frame * 0.15) * 1.5 : 0;
  const breathBob = !npc.moving ? Math.sin(frame * 0.05) * 0.6 : 0;
  const stepBob = npc.moving ? Math.abs(Math.sin(npc.walkPhase)) * -1.2 : 0;
  const walkSwing = npc.moving ? Math.sin(npc.walkPhase) * 2.5 : 0;
  const bob = packBob + breathBob + stepBob;

  // ── Swimming ──
  if (npc.swimming) {
    const ripR = 14 + Math.sin(frame * 0.08) * 2;
    ctx.fillStyle = "rgba(255,255,255,0.40)";
    ctx.beginPath();
    ctx.ellipse(sx, sy + 3, ripR, 5 + Math.sin(frame * 0.06) * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = P.skin;
    roundRect(ctx, sx - 5, sy - 12, 10, 9, 2); ctx.fill();
    ctx.fillStyle = P.hair;
    ctx.fillRect(sx - 5, sy - 12, 10, 3);
    ctx.fillStyle = P.hair;
    ctx.fillRect(sx + 1, sy - 7, 2, 2);
    ctx.fillRect(sx - 3, sy - 7, 2, 2);
    if (npc.moving) {
      const stroke = Math.sin(npc.walkPhase * 2.5) * 7;
      ctx.fillStyle = P.skin;
      ctx.beginPath();
      ctx.ellipse(sx - 8 + stroke, sy - 2, 3, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(sx + 8 - stroke, sy - 2, 3, 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawScreenLabel(ctx, sx, sy - 22, npcLabel(npc), "#2F6FA0");
    return;
  }

  ctx.save();
  ctx.translate(sx, sy + bob);

  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.beginPath();
  ctx.ellipse(0, 3, 12, 4, 0, 0, Math.PI * 2); ctx.fill();

  ctx.save();
  const absF = Math.abs(npc.facingSmooth);
  const fSign = npc.facingSmooth >= 0 ? 1 : -1;
  ctx.scale(Math.max(absF, 0.15) * fSign, 1);

  // Legs
  ctx.fillStyle = P.pants;
  ctx.fillRect(-5, -3 + walkSwing, 4, 8);
  ctx.fillRect(1, -3 - walkSwing, 4, 8);
  // Shoes
  ctx.fillStyle = P.shoe;
  ctx.fillRect(-6, 4 + walkSwing, 5, 3);
  ctx.fillRect(1, 4 - walkSwing, 5, 3);

  // Body
  ctx.fillStyle = P.uniform;
  roundRect(ctx, -7, -17, 14, 16, 3); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.08)";
  ctx.lineWidth = 0.5;
  roundRect(ctx, -7, -17, 14, 16, 3); ctx.stroke();

  // Arms
  ctx.fillStyle = P.uniformDk;
  ctx.fillRect(-10, -15 - walkSwing, 3, 11);
  ctx.fillRect(7, -15 + walkSwing, 3, 11);
  // Hands
  ctx.fillStyle = P.skin;
  ctx.fillRect(-10, -5 - walkSwing, 3, 3);
  ctx.fillRect(7, -5 + walkSwing, 3, 3);

  // Head
  ctx.fillStyle = P.skin;
  roundRect(ctx, -5, -29, 10, 11, 3); ctx.fill();
  // Hair
  ctx.fillStyle = P.hair;
  ctx.fillRect(-5, -29, 10, 4);
  ctx.fillRect(-6, -27, 2, 3);
  // Eyes
  ctx.fillStyle = P.hair;
  ctx.fillRect(1, -23, 2, 2);
  ctx.fillRect(-3, -23, 2, 2);
  // Mouth hint
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(-1, -20, 3, 1);

  // Carrying box
  if (npc.carrying) {
    ctx.fillStyle = "#B87535";
    roundRect(ctx, 7, -13, 10, 10, 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 0.5;
    roundRect(ctx, 7, -13, 10, 10, 2); ctx.stroke();
    // Tape on box
    ctx.fillStyle = "rgba(255,255,255,0.3)";
    ctx.fillRect(10, -13, 3, 10);
  }

  ctx.restore(); // un-flip
  ctx.restore(); // un-translate

  // Label
  drawScreenLabel(ctx, sx, sy - 34 + bob, npcLabel(npc), working ? "#8A6400" : "#5A7A3A");

  // Work count badge
  if (working && workCount > 0) {
    ctx.fillStyle = P.badgeRed;
    ctx.beginPath();
    ctx.arc(sx + 18, sy - 30 + bob, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#FFF";
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(workCount), sx + 18, sy - 29 + bob);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// PARTICLES (ambient dust / floating specks)
// ═══════════════════════════════════════════════════════════════════════════════

export type Particle = {
  sx: number; sy: number;
  vx: number; vy: number;
  size: number; opacity: number;
  life: number; maxLife: number;
};

function spawnParticle(): Particle {
  return {
    sx: Math.random() * CANVAS_W,
    sy: 100 + Math.random() * (CANVAS_H - 200),
    vx: (Math.random() - 0.5) * 0.25,
    vy: -0.08 - Math.random() * 0.2,
    size: 1 + Math.random() * 1.5,
    opacity: 0.12 + Math.random() * 0.14,
    life: Math.floor(Math.random() * 300),
    maxLife: 250 + Math.floor(Math.random() * 200),
  };
}

export function initParticles(count: number): Particle[] {
  return Array.from({ length: count }, () => spawnParticle());
}

export function updateAndDrawParticles(ctx: Ctx, ps: Particle[]) {
  for (const p of ps) {
    p.sx += p.vx;
    p.sy += p.vy;
    p.life++;
    if (p.life > p.maxLife || p.sy < 40 || p.sx < 0 || p.sx > CANVAS_W) {
      Object.assign(p, spawnParticle());
      p.life = 0;
    }
    const fade = Math.max(0, 1 - p.life / p.maxLife);
    ctx.fillStyle = `rgba(255,255,250,${(p.opacity * fade).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// STATIC SCENE (drawn once to offscreen canvas)
// ═══════════════════════════════════════════════════════════════════════════════

export function drawStaticScene(ctx: Ctx) {
  drawBackground(ctx);
  drawBuildingPlatform(ctx);

  // Building floor tiles
  drawFloorTiles(ctx, 15, 15, 740, 560, P.floorA, P.floorB);

  // Sort rooms back-to-front
  const sorted = [...ROOMS].sort((a, b) => (a.x + a.y) - (b.x + b.y));

  for (const room of sorted) {
    // Room floor
    if (room.active) {
      drawFloorTiles(ctx, room.x, room.y, room.w, room.h, P.activeA, P.activeB);
    }
    // Walls
    drawRoomWalls(ctx, room);

    // Inactive dim overlay
    if (!room.active) {
      isoDiamond(ctx, room.x, room.y, room.w, room.h, P.dimOverlay);
      // Simple desk inside inactive rooms
      drawSimpleDesk(ctx, room.x + room.w * 0.3, room.y + room.h * 0.35);
    }

  }

  // Active room furniture (Penyedia Barang) — sorted by depth
  drawPlant(ctx, 35, 35);
  drawDesk(ctx);
  drawRack(ctx);
  drawChair(ctx);
  drawCarpet(ctx, DESK.x - 10, DESK.y - 10, DESK.w + 40, DESK.h + 50);

  // Hallway plants
  drawPlant(ctx, 250, 185);
  drawPlant(ctx, 500, 185);

  // Lounge
  drawLoungeScene(ctx);

  // Pool base (static part)
  drawPoolBase(ctx);
}

export function drawLabels(ctx: Ctx) {
  for (const room of ROOMS) {
    drawRoomLabel(ctx, room);
  }

  const lp = worldToScreen(LOUNGE.x + LOUNGE.w * 0.5, LOUNGE.y + 15);
  ctx.font = "bold 11px 'Inter', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lbl = "Area Santai";
  const tw = ctx.measureText(lbl).width + 18;
  ctx.shadowColor = "rgba(0,0,0,0.10)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  roundRect(ctx, lp.sx - tw / 2, lp.sy - 10, tw, 20, 10);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "#6A8A50";
  ctx.fillText(lbl, lp.sx, lp.sy);
}
