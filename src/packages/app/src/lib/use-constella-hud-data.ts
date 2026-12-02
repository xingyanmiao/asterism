// Fetches and refreshes Constella's local multi-AI HUD data via Tauri IPC.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  fetchConstellaHudData,
  type ConstellaHudData,
} from "@agent-hud/hud/constella-hud-data";

const REFRESH_INTERVAL_MS = 60_000;
const MIN_REFRESH_GAP_MS = 3_000;

export function useConstellaHudData(active = true) {
  const [data, setData] = useState<ConstellaHudData | null>(null);
  const inFlight = useRef(false);
  const lastAt = useRef(0);

  const refresh = useCallback(async (force = false) => {
    if (!isTauri() || inFlight.current) return;
    const now = Date.now();
    if (!force && now - lastAt.current < MIN_REFRESH_GAP_MS) return;
    inFlight.current = true;
    try {
      const next = await fetchConstellaHudData((command) => invoke(command));
      lastAt.current = Date.now();
      setData(next);
    } catch {
      // Non-Constella hosts reject constella_hud_data; fall back cleanly.
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active || !isTauri()) return;
    void refresh(true);
    const timer = setInterval(() => {
      if (!document.hidden) void refresh(false);
    }, REFRESH_INTERVAL_MS);
    const onVisible = () => {
      if (!document.hidden) void refresh(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, refresh]);

  return { data, refresh: () => void refresh(true) };
}
