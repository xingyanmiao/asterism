// Pure geometry for an unopened envelope breaking apart: the side farthest
// from the HUD goes first and the side touching the HUD goes last.
// Zero DOM/React imports.
import type { HUDEdge } from "./model.ts";

/** How long an unopened envelope stays before it breaks apart. */
export const ENVELOPE_LIFETIME_MS = 5000;
export const SHARD_COLUMNS = 5;
export const SHARD_ROWS = 4;
/** Delay between one band of shards and the next, in seconds. */
export const SHARD_STEP = 0.07;
/** How long one shard takes to drift away and fade, in seconds. */
export const SHARD_DURATION = 0.5;

export interface Shard {
  column: number;
  row: number;
  /** The cell as CSS insets, in percent of the envelope. */
  clip: string;
  delay: number;
  /** Where the shard drifts to, in px, and how far it turns. */
  dx: number;
  dy: number;
  rotate: number;
}

/** 0 for the band farthest from the HUD, rising toward the HUD's side. */
export function shardRank(
  edge: HUDEdge,
  column: number,
  row: number,
  columns = SHARD_COLUMNS,
  rows = SHARD_ROWS,
): number {
  switch (edge) {
    case "left":
      return columns - 1 - column;
    case "right":
      return column;
    case "top":
      return rows - 1 - row;
    case "bottom":
      return row;
  }
}

/** Unit vector pointing away from the HUD. */
export function awayFromHUD(edge: HUDEdge): { x: number; y: number } {
  switch (edge) {
    case "left":
      return { x: 1, y: 0 };
    case "right":
      return { x: -1, y: 0 };
    case "top":
      return { x: 0, y: 1 };
    case "bottom":
      return { x: 0, y: -1 };
  }
}

/** A small deterministic jitter in [-1, 1], so shards look scattered
 * without changing between renders. */
function jitter(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
}

export function envelopeShards(edge: HUDEdge): Shard[] {
  const away = awayFromHUD(edge);
  const shards: Shard[] = [];
  for (let row = 0; row < SHARD_ROWS; row += 1) {
    for (let column = 0; column < SHARD_COLUMNS; column += 1) {
      const seed = row * SHARD_COLUMNS + column + 1;
      const rank = shardRank(edge, column, row);
      const top = (row / SHARD_ROWS) * 100;
      const left = (column / SHARD_COLUMNS) * 100;
      const bottom = 100 - ((row + 1) / SHARD_ROWS) * 100;
      const right = 100 - ((column + 1) / SHARD_COLUMNS) * 100;
      const drift = 10 + 6 * Math.abs(jitter(seed + 7));
      const side = 6 * jitter(seed + 13);
      shards.push({
        column,
        row,
        clip: `inset(${top}% ${right}% ${bottom}% ${left}%)`,
        delay: rank * SHARD_STEP + 0.02 * Math.abs(jitter(seed)),
        dx: away.x * drift + away.y * side,
        dy: away.y * drift + away.x * side + 3,
        rotate: 40 * jitter(seed + 29),
      });
    }
  }
  return shards;
}

/** One envelope showing: a new message changes the count and so the key,
 * which brings back an envelope that already broke apart. */
export function envelopeExpiryKey(placement: {
  vendorKey: string;
  count: number;
}): string {
  return `${placement.vendorKey}:${placement.count}`;
}

/** Seconds from the first shard leaving to the last one gone. */
export function shatterLength(): number {
  return (
    (Math.max(SHARD_COLUMNS, SHARD_ROWS) - 1) * SHARD_STEP +
    0.02 +
    SHARD_DURATION
  );
}
