// ─────────────────────────────────────────────────────────────────────────────
// Logic NPC + state machine.
// - mode "working": muter kerja → ke rak → ambil barang → bawa ke meja → packing
// - mode "idle":    jalan-jalan random di lantai / nyemplung kolam
// Semua pure logic (nggak nyentuh canvas), jadi gampang di-test & diubah.
// ─────────────────────────────────────────────────────────────────────────────

import { POOL, FLOOR, DESK_SPOT, RACK_SPOT } from "./officeLayout";

export type Mode = "working" | "idle";
export type WorkStage = "to_rack" | "pick" | "to_desk" | "pack";

export type Npc = {
  x: number;
  y: number;
  tx: number;
  ty: number;
  facing: 1 | -1;
  facingSmooth: number;
  walkPhase: number;
  moving: boolean;
  mode: Mode;
  work: WorkStage;
  workTimer: number;
  carrying: boolean;
  swimming: boolean;
  idleTimer: number;
  idleWait: number;
};

const SPEED = 1.4;
const SWIM_SPEED = 0.7;

export function createNpc(): Npc {
  return {
    x: DESK_SPOT.x,
    y: DESK_SPOT.y,
    tx: DESK_SPOT.x,
    ty: DESK_SPOT.y,
    facing: 1,
    facingSmooth: 1,
    walkPhase: 0,
    moving: false,
    mode: "idle",
    work: "to_rack",
    workTimer: 0,
    carrying: false,
    swimming: false,
    idleTimer: 0,
    idleWait: 0,
  };
}

function dist(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by);
}

function pointInPool(x: number, y: number) {
  return x > POOL.x && x < POOL.x + POOL.w && y > POOL.y && y < POOL.y + POOL.h;
}

function pickIdleTarget(n: Npc) {
  // 35% nyemplung kolam, sisanya jalan random di lantai
  if (Math.random() < 0.35) {
    n.tx = POOL.x + 40 + Math.random() * (POOL.w - 80);
    n.ty = POOL.y + 30 + Math.random() * (POOL.h - 60);
  } else {
    n.tx = FLOOR.minX + Math.random() * (FLOOR.maxX - FLOOR.minX);
    n.ty = FLOOR.minY + Math.random() * (FLOOR.maxY - FLOOR.minY);
  }
  n.idleTimer = 120 + Math.floor(Math.random() * 180); // 2–5 detik
}

export function updateNpc(n: Npc, mode: Mode) {
  const switched = n.mode !== mode;
  n.mode = mode;

  if (mode === "working") {
    if (switched) {
      n.work = "to_rack";
      n.carrying = false;
      n.swimming = false;
    }
    switch (n.work) {
      case "to_rack":
        n.tx = RACK_SPOT.x;
        n.ty = RACK_SPOT.y;
        if (dist(n.x, n.y, n.tx, n.ty) < 4) {
          n.work = "pick";
          n.workTimer = 50; // ~0.8 dtk ambil barang
        }
        break;
      case "pick":
        n.tx = n.x;
        n.ty = n.y;
        n.workTimer -= 1;
        if (n.workTimer <= 0) {
          n.carrying = true;
          n.work = "to_desk";
        }
        break;
      case "to_desk":
        n.tx = DESK_SPOT.x;
        n.ty = DESK_SPOT.y;
        if (dist(n.x, n.y, n.tx, n.ty) < 4) {
          n.work = "pack";
          n.workTimer = 110; // ~1.8 dtk packing
        }
        break;
      case "pack":
        n.tx = n.x;
        n.ty = n.y;
        n.workTimer -= 1;
        if (n.workTimer <= 0) {
          n.carrying = false;
          n.work = "to_rack"; // ulang lagi selama masih ada order
        }
        break;
    }
  } else {
    if (switched) {
      n.carrying = false;
      n.idleWait = 0;
      pickIdleTarget(n);
    }
    n.idleTimer -= 1;
    if (n.idleWait > 0) {
      n.idleWait--;
      n.tx = n.x;
      n.ty = n.y;
      if (n.idleWait <= 0) pickIdleTarget(n);
    } else {
      const reached = dist(n.x, n.y, n.tx, n.ty) < 6;
      if (n.idleTimer <= 0 || reached) {
        n.idleWait = 25 + Math.floor(Math.random() * 80);
      }
    }
  }

  // gerak menuju target
  const dx = n.tx - n.x;
  const dy = n.ty - n.y;
  const d = Math.hypot(dx, dy);
  n.moving = d > 1.5;
  if (n.moving) {
    const inPool = mode === "idle" && pointInPool(n.x, n.y);
    const spd = inPool ? SWIM_SPEED : SPEED;
    const ease = Math.min(1, d / 40);
    const finalSpd = spd * (0.3 + 0.7 * ease);
    n.x += (dx / d) * finalSpd;
    n.y += (dy / d) * finalSpd;
    n.facing = dx >= 0 ? 1 : -1;
    n.walkPhase += inPool ? 0.12 : 0.22;
  }
  n.facingSmooth += (n.facing - n.facingSmooth) * 0.18;
  n.x = Math.max(FLOOR.minX, Math.min(FLOOR.maxX, n.x));
  n.y = Math.max(FLOOR.minY, Math.min(FLOOR.maxY, n.y));
  n.swimming = mode === "idle" && pointInPool(n.x, n.y);
}

// Label status di atas kepala NPC
export function npcLabel(n: Npc): string {
  if (n.mode === "idle") return n.swimming ? "Berenang" : "Santai";
  switch (n.work) {
    case "to_rack":
      return "Ke rak";
    case "pick":
      return "Ambil barang";
    case "to_desk":
      return "Bawa barang";
    case "pack":
      return "Packing";
    default:
      return "Nyiapin";
  }
}