// Unopened envelopes break apart after ENVELOPE_LIFETIME_MS. Hovering pauses
// the countdown, an opened envelope never expires, and a new message (a new
// count) brings the envelope back. Messages stay in the group chat.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConstellaEnvelopePlacement } from "../constella-envelope";
import {
  envelopeExpiryKey,
  ENVELOPE_LIFETIME_MS,
} from "../constella-envelope-shards";

export function useEnvelopeExpiry(
  placements: readonly ConstellaEnvelopePlacement[],
  openedVendor: string | null,
) {
  const timers = useRef(new Map<string, number>());
  const hovered = useRef(new Set<string>());
  const [shattering, setShattering] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());

  const stop = useCallback((key: string) => {
    const timer = timers.current.get(key);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(key);
  }, []);

  const start = useCallback(
    (key: string) => {
      stop(key);
      timers.current.set(
        key,
        window.setTimeout(() => {
          timers.current.delete(key);
          setShattering((prev) => new Set(prev).add(key));
        }, ENVELOPE_LIFETIME_MS),
      );
    },
    [stop],
  );

  useEffect(() => {
    const live = new Set(placements.map(envelopeExpiryKey));
    for (const key of [...timers.current.keys()]) if (!live.has(key)) stop(key);
    const prune = (prev: ReadonlySet<string>) =>
      [...prev].every((key) => live.has(key))
        ? prev
        : new Set([...prev].filter((key) => live.has(key)));
    setShattering(prune);
    setGone(prune);
    for (const placement of placements) {
      const key = envelopeExpiryKey(placement);
      if (placement.vendorKey === openedVendor) stop(key);
      else if (
        !timers.current.has(key) &&
        !hovered.current.has(key) &&
        !shattering.has(key) &&
        !gone.has(key)
      )
        start(key);
    }
  }, [placements, openedVendor, shattering, gone, start, stop]);

  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const timer of all.values()) window.clearTimeout(timer);
      all.clear();
    };
  }, []);

  const pause = useCallback(
    (key: string) => {
      hovered.current.add(key);
      stop(key);
    },
    [stop],
  );
  const resume = useCallback(
    (key: string, opened: boolean) => {
      hovered.current.delete(key);
      if (!opened) start(key);
    },
    [start],
  );
  const finish = useCallback((key: string) => {
    setGone((prev) => new Set(prev).add(key));
    setShattering((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, []);

  return { shattering, gone, pause, resume, finish };
}
