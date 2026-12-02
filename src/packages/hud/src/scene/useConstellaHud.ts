// Constella HUD state hook: resolves Constella agents, maps them to HUDVendor[],
// and manages per-AI white envelope unread messages (click-only, never auto-pops).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "@agent-hud/protocol";
import { snapshotLanguage } from "@agent-hud/ui/format";
import type {
  ConstellaHudAgent,
  ConstellaHudData,
} from "../constella-hud-data";
import {
  constellaAgentsToVendors,
  snapshotToConstellaAgents,
} from "../constella-detail-logic";
import {
  appendEnvelopeEvents,
  clearVendorEnvelopes,
  dismissEnvelopeEvent,
  layoutConstellaEnvelopes,
  shouldShowEnvelope,
  type ConstellaEnvelopeMap,
  type ConstellaEnvelopePlacement,
} from "../constella-envelope";
import type { HUDRect, StripMetrics } from "../geometry";
import type { HUDConfig, HUDEdge, HUDVendor } from "../model";
import { restLogoCenters, type Rest } from "./rest";

export interface ConstellaHudController {
  enabled: boolean;
  agents: ConstellaHudAgent[];
  agentsByKey: Map<string, ConstellaHudAgent>;
  vendors: HUDVendor[] | null;
  envelopes: ConstellaEnvelopeMap;
  envelopeCounts: Record<string, number>;
  openedEnvelopeVendor: string | null;
  selectedEnvelopeMessageId: string | null;
  openEnvelope: (vendorKey: string) => void;
  closeEnvelope: () => void;
  selectEnvelopeMessage: (id: string) => void;
  dismissEnvelopeMessage: (vendorKey: string, id: string) => void;
  clearEnvelopeVendor: (vendorKey: string) => void;
}

export function useConstellaHud({
  constellaMode,
  constellaData,
  snapshot,
  config,
  silenced,
}: {
  constellaMode: boolean;
  constellaData?: ConstellaHudData | null;
  snapshot: Snapshot;
  config: HUDConfig;
  silenced: boolean;
}): ConstellaHudController {
  const enabled = Boolean(constellaMode || constellaData);
  const language = snapshotLanguage(snapshot);

  const agents = useMemo(() => {
    if (!enabled) return [];
    if (constellaData?.agents.length) return constellaData.agents;
    return snapshotToConstellaAgents(snapshot);
  }, [enabled, constellaData, snapshot]);

  const agentsByKey = useMemo(() => {
    const map = new Map<string, ConstellaHudAgent>();
    for (const agent of agents) map.set(agent.iconKey, agent);
    return map;
  }, [agents]);

  const vendors = useMemo(() => {
    if (!enabled || !agents.length) return null;
    return constellaAgentsToVendors(
      agents,
      snapshot,
      constellaData?.generatedAt ?? Date.now(),
      language,
      snapshot.settings.quotaDisplay,
    );
  }, [
    enabled,
    agents,
    snapshot,
    constellaData?.generatedAt,
    language,
    snapshot.settings.quotaDisplay,
  ]);

  // Track seen IslandEvent IDs so pre-existing history does not flood envelopes on startup.
  const seen = useRef<Set<string> | null>(null);
  const [envelopes, setEnvelopes] = useState<ConstellaEnvelopeMap>({});
  const [openedEnvelopeVendor, setOpenedEnvelopeVendor] = useState<
    string | null
  >(null);
  const [selectedEnvelopeMessageId, setSelectedEnvelopeMessageId] = useState<
    string | null
  >(null);

  const allowedKeys = useMemo(
    () => new Set(agents.map((a) => a.iconKey)),
    [agents],
  );

  const items = snapshot.islandEvents?.items ?? [];
  useEffect(() => {
    if (!enabled) return;
    if (seen.current === null) {
      seen.current = new Set(items.map((item) => item.id));
      return;
    }
    const fresh = items.filter((item) => !seen.current!.has(item.id));
    for (const item of items) seen.current.add(item.id);
    if (seen.current.size > 256) {
      seen.current = new Set(items.map((item) => item.id));
    }
    if (!fresh.length || silenced || config.hidesMessages) return;
    setEnvelopes((prev) => appendEnvelopeEvents(prev, fresh, allowedKeys));
  }, [
    enabled,
    snapshot.islandEvents?.revision,
    silenced,
    config.hidesMessages,
    allowedKeys,
  ]);

  // Close the opened envelope card automatically if its last message is dismissed.
  useEffect(() => {
    if (
      openedEnvelopeVendor &&
      !shouldShowEnvelope(envelopes[openedEnvelopeVendor], {
        hidesMessages: config.hidesMessages,
        silenced,
      })
    ) {
      setOpenedEnvelopeVendor(null);
      setSelectedEnvelopeMessageId(null);
    }
  }, [openedEnvelopeVendor, envelopes, config.hidesMessages, silenced]);

  const envelopeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!enabled) return counts;
    for (const [key, list] of Object.entries(envelopes)) {
      if (
        shouldShowEnvelope(list, {
          hidesMessages: config.hidesMessages,
          silenced,
        })
      ) {
        counts[key] = list.length;
      }
    }
    return counts;
  }, [enabled, envelopes, config.hidesMessages, silenced]);

  const openEnvelope = useCallback((vendorKey: string) => {
    setOpenedEnvelopeVendor((prev) => {
      if (prev === vendorKey) {
        setSelectedEnvelopeMessageId(null);
        return null;
      }
      setSelectedEnvelopeMessageId(null);
      return vendorKey;
    });
  }, []);

  const closeEnvelope = useCallback(() => {
    setOpenedEnvelopeVendor(null);
    setSelectedEnvelopeMessageId(null);
  }, []);

  const dismissEnvelopeMessage = useCallback(
    (vendorKey: string, id: string) => {
      setEnvelopes((prev) => dismissEnvelopeEvent(prev, vendorKey, id));
    },
    [],
  );

  const clearEnvelopeVendor = useCallback((vendorKey: string) => {
    setEnvelopes((prev) => clearVendorEnvelopes(prev, vendorKey));
    setOpenedEnvelopeVendor((prev) => (prev === vendorKey ? null : prev));
    setSelectedEnvelopeMessageId(null);
  }, []);

  return {
    enabled,
    agents,
    agentsByKey,
    vendors,
    envelopes,
    envelopeCounts,
    openedEnvelopeVendor,
    selectedEnvelopeMessageId,
    openEnvelope,
    closeEnvelope,
    selectEnvelopeMessage: setSelectedEnvelopeMessageId,
    dismissEnvelopeMessage,
    clearEnvelopeVendor,
  };
}

export function useConstellaSceneEnvelopes({
  constella,
  mode,
  edge,
  strip,
  metrics,
  rest,
  vendors,
  frame,
  cardVisible,
  screen,
  setHovered,
  setPinned,
  suppressHover,
  forceOpen,
  collapse,
}: {
  constella: ConstellaHudController;
  mode: HUDConfig["mode"];
  edge: HUDEdge;
  strip: HUDRect;
  metrics: StripMetrics;
  rest?: Rest;
  vendors: HUDVendor[];
  frame: HUDRect;
  cardVisible: boolean;
  screen: { width: number; height: number };
  setHovered: (key: string | null) => void;
  setPinned: (pinned: boolean) => void;
  suppressHover: { current: boolean };
  forceOpen: () => void;
  collapse: () => void;
}) {
  const foldedLogos = Boolean(rest?.style === "logos" && rest.folded);
  const placements: ConstellaEnvelopePlacement[] = useMemo(() => {
    if (!constella.enabled || mode === "notch") return [];
    const anchorStrip = foldedLogos && rest ? rest.shape : strip;
    const anchorMetrics =
      foldedLogos && rest
        ? {
            centers: restLogoCenters(rest.logos, vendors.length),
            mark: rest.logos.mark,
            padding: {
              top: rest.logos.pad,
              right: rest.logos.pad,
              bottom: rest.logos.pad,
              left: rest.logos.pad,
            },
          }
        : metrics;
    return layoutConstellaEnvelopes({
      edge,
      strip: anchorStrip,
      metrics: anchorMetrics,
      vendorKeys: vendors.map((v) => v.key),
      counts: constella.envelopeCounts,
      surfaceRect: frame,
      surfaceVisible: cardVisible,
      screen,
    });
  }, [
    constella.enabled,
    constella.envelopeCounts,
    mode,
    edge,
    strip,
    metrics,
    foldedLogos,
    rest?.shape.x,
    rest?.shape.y,
    rest?.shape.width,
    rest?.shape.height,
    rest?.logos.mark,
    rest?.logos.pad,
    rest?.logos.gap,
    vendors,
    frame,
    cardVisible,
    screen.width,
    screen.height,
  ]);
  const rects = useMemo(
    () => placements.map((item) => item.rect),
    [placements],
  );
  const closeSurface = useCallback(() => {
    constella.closeEnvelope();
    setPinned(false);
    suppressHover.current = true;
    collapse();
  }, [constella.closeEnvelope, setPinned, suppressHover, collapse]);
  const onClickEnvelope = useCallback(
    (vendorKey: string) => {
      const closing = constella.openedEnvelopeVendor === vendorKey;
      constella.openEnvelope(vendorKey);
      if (closing) {
        setPinned(false);
        collapse();
      } else {
        setHovered(vendorKey);
        setPinned(true);
        forceOpen();
      }
    },
    [
      constella.openedEnvelopeVendor,
      constella.openEnvelope,
      setHovered,
      setPinned,
      forceOpen,
      collapse,
    ],
  );
  return { placements, rects, closeSurface, onClickEnvelope };
}
