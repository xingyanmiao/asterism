import type { Snapshot } from "@agent-hud/protocol";
import { useState } from "react";
import type { useConstellaHudData } from "../../lib/use-constella-hud-data";
import { useAccountReaders } from "../AccountReaders";
import type { DispatchSettingsState } from "../DispatchSettings";
import { AddApiKeyDialog } from "./AddApiKeyDialog";
import { DefaultSupervisor } from "./DefaultSupervisor";
import type { UsageTarget } from "../UsageOverview";
import { MemberCard, type MemberAccountSettings } from "./MemberCard";
import { resolveActiveSupervisor } from "./helpers";
import type {
  AgentProfile,
  ApiKeyEntry,
  ExtensionsCallbacks,
  GroupOverride,
  SupervisorConfig,
} from "./types";
import "./extensions.css";

export function ExtensionsPage({
  agents,
  apiKeys,
  groupOverrides,
  supervisor,
  callbacks,
  dispatch,
  snapshot,
  active,
  onOpenUsage,
  memberAccounts,
  hud,
  dark,
}: {
  agents: readonly AgentProfile[];
  apiKeys: readonly ApiKeyEntry[];
  groupOverrides: readonly GroupOverride[];
  supervisor: SupervisorConfig;
  callbacks: ExtensionsCallbacks;
  dispatch: DispatchSettingsState;
  snapshot: Snapshot | null;
  active: boolean;
  onOpenUsage: (target: UsageTarget) => void;
  memberAccounts: MemberAccountSettings;
  hud: ReturnType<typeof useConstellaHudData>;
  dark: boolean;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const readers = useAccountReaders(hud.refresh);
  const activeSupervisor = resolveActiveSupervisor(supervisor, agents);

  async function refreshDiscovery() {
    if (!callbacks.onRefreshDiscovery || refreshing) return;
    setRefreshing(true);
    try {
      await callbacks.onRefreshDiscovery();
      if (active) hud.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  const members = [
    ...agents.filter((agent) => agent.source.kind === "local"),
    "grok-bot",
    "deepseek",
    ...agents.filter((agent) => agent.source.kind === "api-key"),
  ] as const;

  return (
    <div
      className={`constella-ext constella-members${dark ? " constella-ext--dark" : ""}`}
    >
      <header className="constella-ext__header">
        <h1 className="constella-ext__header-title">星汇 · 成员</h1>
        <select
          className="constella-ext__select constella-ext__select--compact"
          aria-label="添加成员"
          value=""
          onChange={(event) => {
            if (event.target.value === "detect") void refreshDiscovery();
            if (event.target.value === "key") setDialogOpen(true);
          }}
        >
          <option value="" disabled>
            + 添加成员
          </option>
          <option
            value="detect"
            disabled={refreshing || !callbacks.onRefreshDiscovery}
          >
            {refreshing ? "检测中…" : "重新检测本机工具"}
          </option>
          <option value="key">用 API Key 接入</option>
        </select>
      </header>

      <div className="constella-ext__scroll constella-ext__main constella-members__scroll">
        <div className="constella-ext__main-inner">
          <DefaultSupervisor
            agents={agents}
            supervisor={supervisor}
            activeSupervisor={activeSupervisor}
            onChange={callbacks.onChangeSupervisor}
          />
          <section
            className="constella-members__list"
            aria-label="成员列表"
            data-guide="agents-list"
          >
            {readers.error && <p role="alert">{readers.error}</p>}
            {members.map((member) => {
              const source =
                typeof member === "string" ? undefined : member.source;
              return (
                <MemberCard
                  key={typeof member === "string" ? member : member.id}
                  member={member}
                  apiKeyEntry={
                    source?.kind === "api-key"
                      ? apiKeys.find((entry) => entry.id === source.keyId)
                      : undefined
                  }
                  isSupervisor={
                    typeof member !== "string" &&
                    activeSupervisor?.id === member.id
                  }
                  groupOverrides={groupOverrides}
                  callbacks={callbacks}
                  dispatch={dispatch}
                  readers={readers}
                  snapshot={snapshot}
                  hud={hud.data}
                  onOpenUsage={onOpenUsage}
                  memberAccounts={memberAccounts}
                  active={active}
                />
              );
            })}
          </section>
        </div>
      </div>

      <AddApiKeyDialog
        open={dialogOpen}
        saveDisabled
        onClose={() => setDialogOpen(false)}
        onSubmit={callbacks.onAddApiKey}
        dark={dark}
      />
    </div>
  );
}
