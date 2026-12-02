import { useEffect, useMemo, useState, type ComponentProps } from "react";
import type { Snapshot } from "@agent-hud/protocol";
import { HeldPanel } from "../held/HeldPanel";
import type { EndPanels } from "../ends/useEndPanels";
import { InspectPanel } from "../inspect/InspectPanel";
import type { HUDVendor } from "../model";
import type { PanelServices } from "../PanelContext";
import type { ListedSessions } from "../panel/listed-sessions";
import { AlertStack } from "./AlertStack";
import { ConstellaDetailPanel } from "./ConstellaDetailPanel";
import { ConstellaEnvelopePanel } from "./ConstellaEnvelopes";
import { ConstellaNotchOverview } from "./ConstellaNotchOverview";
import { useMeasured } from "./MeasuringCopy";
import { PanelBody } from "./PanelBody";
import type { ConstellaHudController } from "./useConstellaHud";

type Alerts = ComponentProps<typeof AlertStack>;
type Body = ComponentProps<typeof PanelBody>;

/** The usage panel's body: the alert on show, the clipboard's inspector or
 * the messages not delivered, over the usage panel. The panel on show draws it, and so does a hidden
 * copy that measures its natural height (no `maxHeight`) for its next
 * opening, over the snapshot that copy last drew (`measured`). */
export function useScenePanel({
  snapshot,
  config,
  panels: { clip, held },
  light,
  handoff,
  requests,
  request,
  event,
  news,
  decide,
  openSettings,
  onStats,
  inUsagePanel,
  open,
  pinned,
  phase,
  pointerInside,
  focusedVendor,
  footer,
  update,
  delivery,
  services,
  listed,
  constella,
  onCloseDetail,
  onConstellaRefresh,
}: Omit<Alerts, "botLogos"> &
  Omit<Body, "alertStack" | "dismissNews" | "focusVendor"> & {
    panels: Pick<EndPanels, "clip" | "held">;
    /** Whether a click holds the panel open: from the hover's peek to the full panel. */
    pinned: boolean;
    /** The hover's phase: anything but collapsed draws the copy again. */
    phase: string;
    pointerInside: boolean;
    focusedVendor?: HUDVendor;
    services: PanelServices | null;
    listed: ListedSessions;
    constella?: ConstellaHudController;
    onCloseDetail?: () => void;
    onConstellaRefresh?: () => void;
  }) {
  const [notchSelectedKey, setNotchSelectedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setNotchSelectedKey(null);
  }, [open]);

  const envelopeItems =
    constella?.enabled && constella.openedEnvelopeVendor
      ? (constella.envelopes[constella.openedEnvelopeVendor] ?? [])
      : [];
  const constellaAgent =
    constella?.enabled && focusedVendor
      ? constella.agentsByKey.get(focusedVendor.key)
      : undefined;
  const notchAgent =
    constella?.enabled && config.mode === "notch" && notchSelectedKey
      ? constella.agentsByKey.get(notchSelectedKey)
      : undefined;
  const eventContent = clip.viewing ? (
    <InspectPanel clip={clip} light={light} handoff={handoff} />
  ) : held.viewing ? (
    <HeldPanel held={held} light={light} handoff={handoff} />
  ) : request || event ? (
    <AlertStack
      requests={requests}
      request={request}
      event={event}
      news={news}
      decide={decide}
      openSettings={openSettings}
      onStats={onStats}
      handoff={handoff}
      light={light}
      snapshot={snapshot}
      botLogos={config.botLogos}
    />
  ) : null;
  const panelBody = (shown: Snapshot, maxHeight?: number) => {
    if (
      constella?.enabled &&
      envelopeItems.length &&
      constella.openedEnvelopeVendor
    ) {
      const vendor = constella.openedEnvelopeVendor;
      return (
        <ConstellaEnvelopePanel
          items={envelopeItems}
          selectedId={constella.selectedEnvelopeMessageId}
          snapshot={shown}
          light={light}
          botLogos={config.botLogos}
          onSelect={constella.selectEnvelopeMessage}
          onDismiss={(id) => constella.dismissEnvelopeMessage(vendor, id)}
          onClearAll={() => {
            constella.clearEnvelopeVendor(vendor);
            onCloseDetail?.();
          }}
          onClose={() => {
            constella.closeEnvelope();
            onCloseDetail?.();
          }}
          onStats={onStats}
          handoff={handoff}
        />
      );
    }
    if (constella?.enabled && !eventContent) {
      if (config.mode === "notch") {
        if (notchAgent) {
          return (
            <ConstellaDetailPanel
              agent={notchAgent}
              snapshot={shown}
              light={light}
              active={open}
              onClose={() => setNotchSelectedKey(null)}
              onRefresh={onConstellaRefresh}
              maxHeight={maxHeight}
            />
          );
        }
        return (
          <ConstellaNotchOverview
            agents={constella.agents}
            light={light}
            onSelectAgent={(key) => {
              setNotchSelectedKey(key);
              onConstellaRefresh?.();
            }}
            maxHeight={maxHeight}
          />
        );
      }
      if (constellaAgent) {
        return (
          <ConstellaDetailPanel
            agent={constellaAgent}
            snapshot={shown}
            light={light}
            active={open}
            onClose={() => onCloseDetail?.()}
            onRefresh={onConstellaRefresh}
            maxHeight={maxHeight}
          />
        );
      }
    }
    return (
      <PanelBody
        snapshot={shown}
        maxHeight={maxHeight}
        alertStack={eventContent}
        inUsagePanel={inUsagePanel}
        event={event}
        open={open}
        config={config}
        focusVendor={focusedVendor?.name}
        light={light}
        footer={footer}
        update={update}
        dismissNews={news.dismiss}
        delivery={delivery}
      />
    );
  };
  // A pointer move never draws the copy again, and at rest (collapsed, no
  // card out, the pointer away) neither does a data update: it keeps the
  // snapshot it last drew and catches up as the pointer arrives, the panel
  // opens or a card comes out.
  const measuring =
    open || phase !== "collapsed" || pointerInside || Boolean(request || event);
  const configKey = useMemo(() => JSON.stringify(config), [config]);
  // What the copy draws, taken when something it shows changes.
  const measured = useMeasured(snapshot, services, listed, measuring, [
    configKey,
    light,
    open,
    // A click on the peek opens the full panel without changing `open`.
    pinned,
    focusedVendor?.name,
    request,
    event,
    news.queue,
    news.ends.view === "tail" ? news.ends.tail : news.ends.view,
    clip.viewing && clip.panel.shape,
    held.viewing && held.shape,
    inUsagePanel,
    delivery,
    constella?.openedEnvelopeVendor,
    constella?.selectedEnvelopeMessageId,
    envelopeItems.length,
    constellaAgent?.id,
    notchSelectedKey,
  ]);
  return { panelBody, measured };
}
