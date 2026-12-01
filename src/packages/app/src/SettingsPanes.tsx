import type { PanelLayout, SourcePreferences } from "@agent-hud/protocol";
import type { NativeHUDMonitor } from "./lib/use-hud-geometry";
import AgentsPage from "./settings/agents/AgentsPage";
import { useT } from "@agent-hud/ui/format-context";
import { LoadingState } from "./LoadingState";
import type { AgentPluginItem } from "./settings/agent-plugins/types";
import { ToggleRow } from "./settings/SettingsControls";
import { DisplayPane } from "./settings/DisplayPane";
import { ExperimentalPane } from "./settings/ExperimentalPane";
import { GeneralPane } from "./settings/GeneralPane";
import { LocalNetworkPane } from "./settings/LocalNetworkPane";
import { PricesPane } from "./settings/PricesPane";
import { RelaysPane } from "./settings/RelaysPane";
import { UpdatesPane } from "./settings/UpdatesPane";
import {
  Page,
  Section,
  type SettingsPaneProps,
} from "./settings/SettingsPrimitives";

export default function SettingsPane({
  page,
  settingsProps,
  localOnly = false,
  ready,
  selectedId,
  monitors,
  selectScreen,
  layout,
  onLayout,
  preferences,
  onPreferences,
  agentPlugins = [],
  request,
  agent,
}: {
  page: string;
  settingsProps: SettingsPaneProps;
  localOnly?: boolean;
  ready: boolean;
  selectedId: string;
  monitors: NativeHUDMonitor[];
  selectScreen: (id: string) => void;
  layout: PanelLayout;
  onLayout: (layout: PanelLayout) => Promise<unknown>;
  preferences: Record<string, SourcePreferences>;
  onPreferences: (source: string, patch: SourcePreferences) => Promise<unknown>;
  agentPlugins?: AgentPluginItem[];
  request: (method: string, params?: unknown) => Promise<unknown>;
  /** On Agents, the client whose page a link opened. */
  agent?: string | null;
}) {
  const t = useT();
  if (page === "general")
    return <GeneralPane {...settingsProps} localOnly={localOnly} />;
  if (page === "prices") return <PricesPane {...settingsProps} />;
  if (page === "relays") return <RelaysPane {...settingsProps} />;
  if (page === "local-network") return <LocalNetworkPane {...settingsProps} />;
  if (page === "updates") return <UpdatesPane {...settingsProps} />;
  if (page === "experimental") return <ExperimentalPane {...settingsProps} />;
  if (page === "display")
    return ready && selectedId ? (
      <DisplayPane
        key={selectedId}
        {...settingsProps}
        monitors={monitors}
        selectedScreenId={selectedId}
        onSelectScreen={selectScreen}
      />
    ) : (
      <LoadingState label={t("Reading displays…")} />
    );
  if (page === "agents" && localOnly) {
    return (
      <Page>
        <Section title={t("Local session logs")}>
          {(
            [
              ["claude", "Claude Code"],
              ["codex", "Codex"],
            ] as const
          ).map(([id, name]) => (
            <ToggleRow
              key={id}
              title={name}
              checked={
                settingsProps.snapshot.clients?.find(
                  (client) => client.id === id,
                )?.enabled !== false
              }
              change={(enabled) =>
                void settingsProps.action("set_provider", { id, enabled })
              }
            />
          ))}
        </Section>
      </Page>
    );
  }
  if (page === "agents")
    return (
      <AgentsPage
        key={agent ?? ""}
        open={agent}
        snapshot={settingsProps.snapshot}
        action={settingsProps.action}
        active={settingsProps.active}
        layout={layout}
        onLayout={onLayout}
        preferences={preferences}
        onPreferences={onPreferences}
        items={agentPlugins}
        request={request}
      />
    );
  return null;
}
