// Pure pointer hit-testing helpers extracted from useHUDInteraction so each
// module stays concise and focused.
import { horizontal, type HUDRect } from "../geometry.ts";
import type { HUDConfig, HUDEdge, HUDVendor } from "../model.ts";
import { restLogoCenters, type Rest } from "./rest.ts";

/** Native input is authoritative while a transparent host toggles mouse passthrough. */
export interface HUDNativePointer {
  inside: boolean;
  point: { x: number; y: number } | null;
  buttons: number | null;
  altKey: boolean | null;
  ctrlKey: boolean | null;
  metaKey: boolean | null;
  shiftKey: boolean | null;
}

const HUD_INTERACTIVE_SELECTOR =
  ".hud-resting-strip, .hud-rest-zone, .hud-expanded-surface, .hud-grab-surface, .hud-hover-floor, .hud-dock-end, .hud-envelope";

/** Whether a pointer point lies within any of the supplied rects. */
export function pointInAnyRect(
  point: { x: number; y: number },
  rects?: readonly HUDRect[],
): boolean {
  if (!rects?.length) return false;
  return rects.some(
    (r) =>
      point.x >= r.x &&
      point.x <= r.x + r.width &&
      point.y >= r.y &&
      point.y <= r.y + r.height,
  );
}

/** Whether a DOM pointerLeave target stays inside an interactive HUD surface. */
export function isHUDInteractiveTarget(
  relatedTarget?: EventTarget | null,
): boolean {
  return Boolean(
    relatedTarget instanceof Element &&
    relatedTarget.closest(HUD_INTERACTIVE_SELECTOR),
  );
}

/** Active hit-test geometry: folded side-notch strip uses its compact shape & logo centers. */
export function activeStripHitGeometry(
  strip: HUDRect,
  centers: readonly number[],
  vendorCount: number,
  rest?: Rest,
): { strip: HUDRect; centers: readonly number[] } {
  if (rest?.style === "logos" && rest.folded) {
    return {
      strip: rest.shape,
      centers: restLogoCenters(rest.logos, vendorCount),
    };
  }
  return { strip, centers };
}

/** Resolve which AI vendor sits under a client-space pointer coordinate. */
export function findVendorUnderPointer({
  clientX,
  clientY,
  bounds,
  mode,
  edge,
  strip,
  centers,
  vendors,
}: {
  clientX: number;
  clientY: number;
  bounds: { left: number; top: number } | null | undefined;
  mode: HUDConfig["mode"];
  edge: HUDEdge;
  strip: HUDRect;
  centers: readonly number[];
  vendors: readonly Pick<HUDVendor, "key">[];
}): string | null {
  if (!bounds || mode === "notch") return null;
  const x = clientX - bounds.left - strip.x;
  const y = clientY - bounds.top - strip.y;
  if (x < 0 || y < 0 || x > strip.width || y > strip.height) return null;
  const along = horizontal(edge) ? x : y;
  let index = -1;
  let distance = Infinity;
  for (let candidate = 0; candidate < centers.length; candidate++) {
    const delta = Math.abs(centers[candidate] - along);
    if (delta < distance) {
      index = candidate;
      distance = delta;
    }
  }
  return vendors[index]?.key ?? null;
}
