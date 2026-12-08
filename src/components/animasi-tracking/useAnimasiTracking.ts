"use client";

import { useEffect, useState } from "react";
import type { Mode } from "./npc";

const POLL_MS = 8000;

// Data layer: polling status divisi dari GET /api/animasi-tracking.
export function useAnimasiTracking() {
  const [status, setStatus] = useState<Mode>("idle");
  const [diproses, setDiproses] = useState(0);
  const [lastUpdate, setLastUpdate] = useState("-");
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    async function fetchStatus() {
      try {
        const res = await fetch("/api/animasi-tracking", { cache: "no-store" });
        const json = await res.json();
        if (!alive || !json?.success) {
          if (alive) setError(true);
          return;
        }
        const pb = json.data.penyediaBarang as { status: Mode; diproses: number };
        setStatus(pb.status);
        setDiproses(pb.diproses);
        setLastUpdate(new Date().toLocaleTimeString("id-ID"));
        setError(false);
      } catch {
        if (alive) setError(true);
      }
    }
    fetchStatus();
    const id = setInterval(fetchStatus, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return { status, diproses, lastUpdate, error, pollSeconds: POLL_MS / 1000 };
}