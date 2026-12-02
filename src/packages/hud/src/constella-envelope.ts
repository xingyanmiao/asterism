// Pure Constella white envelope state & collision-free layout geometry.
// Zero DOM/React imports.
import type { IslandEvent } from "@agent-hud/protocol";
import { agentArtworkKey } from "./agent-artwork.ts";
import type { TailItem } from "./ends/end-queue.ts";
import type { HUDRect, StripMetrics } from "./geometry.ts";
import type { HUDEdge } from "./model.ts";

export type ConstellaEnvelopeMap = Record<string, TailItem[]>;

export const ENVELOPE_LIMIT_PER_AGENT = 32;
export const ENVELOPE_WIDTH = 22;
export const ENVELOPE_HEIGHT = 17;
export const ENVELOPE_GAP = 6;

export interface ConstellaEnvelopePlacement {
  vendorKey: string;
  count: number;
  rect: HUDRect;
  dodged: boolean;
}

/** Pure condition: show a white envelope iff the agent has unread messages and messages are not hidden/silenced. */
export function shouldShowEnvelope(
  messages: readonly TailItem[] | undefined,
  options: { hidesMessages?: boolean; silenced?: boolean } = {},
): boolean {
  if (options.hidesMessages || options.silenced) return false;
  return Boolean(messages && messages.length > 0);
}

/** Append new eligible IslandEvents to their owning AI's envelope queue (newest first, deduped). */
export function appendEnvelopeEvents(
  current: ConstellaEnvelopeMap,
  events: readonly IslandEvent[],
  allowedVendors?: ReadonlySet<string>,
): ConstellaEnvelopeMap {
  let next = current;
  for (const event of events) {
    if (event.islandAlert === false) continue;
    const key = agentArtworkKey(event.source);
    if (allowedVendors && !allowedVendors.has(key)) continue;
    const existing = next[key] ?? [];
    if (existing.some((item) => item.id === event.id)) continue;
    if (next === current) next = { ...current };
    const item: TailItem = { id: event.id, at: event.at, event };
    next[key] = [item, ...existing].slice(0, ENVELOPE_LIMIT_PER_AGENT);
  }
  return next;
}

/** Remove one message from an AI's envelope queue. */
export function dismissEnvelopeEvent(
  current: ConstellaEnvelopeMap,
  vendorKey: string,
  eventId: string,
): ConstellaEnvelopeMap {
  const existing = current[vendorKey];
  if (!existing) return current;
  const remaining = existing.filter((item) => item.id !== eventId);
  if (remaining.length === existing.length) return current;
  const next = { ...current };
  if (remaining.length) next[vendorKey] = remaining;
  else delete next[vendorKey];
  return next;
}

/** Clear all unread envelope messages for one AI. */
export function clearVendorEnvelopes(
  current: ConstellaEnvelopeMap,
  vendorKey: string,
): ConstellaEnvelopeMap {
  if (!current[vendorKey]?.length) return current;
  const next = { ...current };
  delete next[vendorKey];
  return next;
}

const clamp = (value: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, value));

export function rectsOverlap(a: HUDRect, b: HUDRect, margin = 0): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  );
}

/**
 * Compute each visible white envelope's position beside its AI icon:
 * - Vertical strip (`left` / `right`): outer-bottom corner of that AI's icon row.
 * - Horizontal strip (`top` / `bottom`): directly below (`top`) or above (`bottom`) that AI's icon.
 * When a hover capsule or detail panel (`surfaceRect`) is open, any envelope
 * that would overlap it moves clear of `surfaceRect` so neither blocks the other.
 */
export function layoutConstellaEnvelopes({
  edge,
  strip,
  metrics,
  vendorKeys,
  counts,
  surfaceRect,
  surfaceVisible,
  screen,
  width = ENVELOPE_WIDTH,
  height = ENVELOPE_HEIGHT,
  gap = ENVELOPE_GAP,
}: {
  edge: HUDEdge;
  strip: HUDRect;
  metrics: Pick<StripMetrics, "centers" | "mark" | "padding">;
  vendorKeys: readonly string[];
  counts: Readonly<Record<string, number>>;
  surfaceRect?: HUDRect | null;
  surfaceVisible?: boolean;
  screen: { width: number; height: number };
  width?: number;
  height?: number;
  gap?: number;
}): ConstellaEnvelopePlacement[] {
  const isHorizontal = edge === "top" || edge === "bottom";
  const maxX = Math.max(0, screen.width - width);
  const maxY = Math.max(0, screen.height - height);
  const obstacle = surfaceVisible && surfaceRect ? surfaceRect : null;
  const placed: ConstellaEnvelopePlacement[] = [];

  for (let index = 0; index < vendorKeys.length; index++) {
    const key = vendorKeys[index];
    const count = counts[key] ?? 0;
    if (count <= 0) continue;
    const center = metrics.centers[index];
    if (center == null) continue;

    // Resting anchor: outer-bottom corner when vertical; directly below/above icon when horizontal.
    let x: number;
    let y: number;
    if (isHorizontal) {
      x = clamp(Math.round(strip.x + center - width / 2), 0, maxX);
      y =
        edge === "top"
          ? clamp(Math.round(strip.y + strip.height + gap), 0, maxY)
          : clamp(Math.round(strip.y - gap - height), 0, maxY);
    } else {
      x =
        edge === "left"
          ? clamp(Math.round(strip.x + strip.width + gap), 0, maxX)
          : clamp(Math.round(strip.x - gap - width), 0, maxX);
      y = clamp(
        Math.round(strip.y + center + metrics.mark / 2 - height + 2),
        0,
        maxY,
      );
    }

    let rect: HUDRect = { x, y, width, height };
    let dodged = false;

    if (obstacle && rectsOverlap(rect, obstacle, 2)) {
      dodged = true;
      const candidates: HUDRect[] = isHorizontal
        ? edge === "top"
          ? [
              // Move downward below the expanded capsule / detail panel.
              {
                x,
                y: Math.round(obstacle.y + obstacle.height + gap),
                width,
                height,
              },
              {
                x: Math.round(obstacle.x + obstacle.width + gap),
                y,
                width,
                height,
              },
              { x: Math.round(obstacle.x - gap - width), y, width, height },
            ]
          : [
              // Move upward above the expanded capsule / detail panel.
              { x, y: Math.round(obstacle.y - gap - height), width, height },
              {
                x: Math.round(obstacle.x + obstacle.width + gap),
                y,
                width,
                height,
              },
              { x: Math.round(obstacle.x - gap - width), y, width, height },
            ]
        : edge === "left"
          ? [
              // Move outward to the right of the hover capsule / detail panel.
              {
                x: Math.round(obstacle.x + obstacle.width + gap),
                y,
                width,
                height,
              },
              {
                x,
                y: Math.round(obstacle.y + obstacle.height + gap),
                width,
                height,
              },
              { x, y: Math.round(obstacle.y - gap - height), width, height },
            ]
          : [
              // Move outward to the left of the hover capsule / detail panel.
              { x: Math.round(obstacle.x - gap - width), y, width, height },
              {
                x,
                y: Math.round(obstacle.y + obstacle.height + gap),
                width,
                height,
              },
              { x, y: Math.round(obstacle.y - gap - height), width, height },
            ];

      const valid = candidates.find(
        (c) =>
          c.x >= 0 &&
          c.y >= 0 &&
          c.x + c.width <= screen.width &&
          c.y + c.height <= screen.height &&
          !rectsOverlap(c, obstacle, 1),
      );
      if (valid) {
        rect = valid;
      } else {
        // Fallback: clamp primary dodge candidate to screen.
        rect = {
          x: clamp(candidates[0].x, 0, maxX),
          y: clamp(candidates[0].y, 0, maxY),
          width,
          height,
        };
      }
    }

    // Avoid overlapping an already-placed envelope.
    for (const other of placed) {
      if (!rectsOverlap(rect, other.rect, 2)) continue;
      if (isHorizontal) {
        const nextX = other.rect.x + other.rect.width + 4;
        if (nextX <= maxX) rect = { ...rect, x: nextX };
      } else {
        const nextY = other.rect.y + other.rect.height + 4;
        if (nextY <= maxY) rect = { ...rect, y: nextY };
      }
    }

    placed.push({ vendorKey: key, count, rect, dodged });
  }

  return placed;
}
