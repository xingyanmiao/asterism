// Pure focus and peek sizing helper shared by useHUDLayout.
import type { Approval, IslandEvent, Snapshot } from "@agent-hud/protocol";
import { snapshotLanguage } from "@agent-hud/ui/format";
import type { ConstellaHudAgent } from "../constella-hud-data";
import { vendorKey, type HUDConfig, type HUDVendor } from "../model";
import { peekLineWidth } from "./AgentPeek";
import { constellaPeekSize } from "./ConstellaHoverCapsule";

export interface ConstellaLayoutInput {
  enabled: boolean;
  agentsByKey: Map<string, ConstellaHudAgent>;
  openedEnvelopeVendor: string | null;
}

export function resolveFocusedVendor({
  fromEnd,
  sender,
  config,
  inUsagePanel,
  vendors,
  hovered,
  constella,
}: {
  fromEnd: unknown;
  sender?: Approval | IslandEvent;
  config: HUDConfig;
  inUsagePanel: boolean;
  vendors: HUDVendor[];
  hovered: string | null;
  constella?: ConstellaLayoutInput;
}) {
  const constellaOn = Boolean(constella?.enabled);
  const envelopeOpen = Boolean(constella?.openedEnvelopeVendor);
  const focusedVendor = fromEnd
    ? undefined
    : sender && config.mode !== "notch" && !inUsagePanel
      ? vendors.find((v) => v.key === vendorKey(sender.source))
      : envelopeOpen && config.mode !== "notch"
        ? vendors.find((v) => v.key === constella!.openedEnvelopeVendor)
        : (config.separatesAgents || constellaOn) && config.mode !== "notch"
          ? vendors.find((v) => v.key === hovered)
          : undefined;
  const focusedConstellaAgent =
    constellaOn && focusedVendor
      ? constella!.agentsByKey.get(focusedVendor.key)
      : undefined;
  return { constellaOn, envelopeOpen, focusedVendor, focusedConstellaAgent };
}

export function resolvePeekSize({
  simplePeek,
  focusedVendor,
  focusedConstellaAgent,
  scale,
  snapshot,
  peekTuck,
}: {
  simplePeek: boolean;
  focusedVendor?: HUDVendor;
  focusedConstellaAgent?: ConstellaHudAgent;
  scale: number;
  snapshot: Snapshot;
  peekTuck: number;
}): { width: number; height: number } | null {
  if (!focusedVendor) return null;
  if (simplePeek && focusedConstellaAgent) {
    return constellaPeekSize(
      focusedConstellaAgent,
      scale,
      snapshotLanguage(snapshot),
      peekTuck,
      snapshot.settings.quotaDisplay,
    );
  }
  if (simplePeek) {
    return {
      width: peekLineWidth(
        focusedVendor,
        scale,
        snapshotLanguage(snapshot),
        peekTuck,
        snapshot.settings.quotaDisplay,
      ),
      height: 26 * scale,
    };
  }
  return {
    width: 196 * scale,
    height:
      (20 +
        (1 + focusedVendor.quotas.length + (focusedVendor.balance ? 1 : 0)) *
          18) *
      scale,
  };
}

/** Detail card width clamped so it never overflows beside the expanded strip. */
export function constellaDetailWidth(
  screenWidth: number,
  stripWidth: number,
  isHorizontal: boolean,
): number {
  return Math.min(
    Math.max(240, screenWidth - (isHorizontal ? 16 : stripWidth + 16)),
    380,
  );
}

/** Maximum detached panel height so top/bottom expanded strips never clip the panel. */
export function maxExpandedPanelHeight(
  screenHeight: number,
  stripHeight: number,
  detachedHorizontal: boolean,
): number {
  return detachedHorizontal
    ? Math.max(120, screenHeight - stripHeight - 16)
    : screenHeight - 80;
}
