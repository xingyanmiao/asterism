import type { Snapshot } from "@agent-hud/protocol";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { useConstellaHudData } from "../../lib/use-constella-hud-data";
import {
  AccountReaderSwitch,
  readerNames,
  type Reader,
  type useAccountReaders,
} from "../AccountReaders";
import type { DispatchSettingsState } from "../DispatchSettings";
import type { ComponentProps } from "react";
import { TooltipProvider } from "@agent-hud/ui/components/tooltip";
import { useT } from "@agent-hud/ui/format-context";
import {
  AgentAccountPaths,
  AgentAccounts,
} from "../../settings/agents/AgentAccounts";
import { usePerform } from "../../settings/agents/use-perform";
import { Notice } from "../../settings/SettingsPrimitives";
import type { UsageTarget } from "../UsageOverview";
import { AgentDetails } from "./AgentDetails";
import { useAgentModels } from "./use-agent-models";
import { AgentSettings } from "./AgentSettings";
import {
  AGENT_STATUS_META,
  countGroupsOverridingAgent,
  formatModelLabel,
  modelThinkingSettings,
  resolveThinkingEffort,
  thinkingLabel,
} from "./helpers";
import type {
  AgentProfile,
  ApiKeyEntry,
  ExtensionsCallbacks,
  GroupOverride,
} from "./types";

export type MemberAccountSettings = Pick<
  ComponentProps<typeof AgentAccounts>,
  "action" | "layout" | "onLayout"
>;

type HudData = ReturnType<typeof useConstellaHudData>["data"];
type HudAgent = NonNullable<HudData>["agents"][number];
type ReaderMember = "grok-bot" | "deepseek";

const readerById: Partial<Record<string, Reader>> = {
  "claude-code": "claude",
  cursor: "cursor",
  "grok-bot": "grokBot",
  deepseek: "deepseek",
};

function signInLabel(
  snapshot: Snapshot | null,
  providerId: string,
  hud?: HudAgent,
) {
  const status = snapshot?.providers.find(
    (provider) => provider.id === providerId,
  )?.accountStatus;
  const accounts = snapshot?.accounts?.filter(
    (account) =>
      account.provider === providerId &&
      account.current !== false &&
      !account.stale,
  );
  if (status?.failure === "signedOut") return "未登录";
  if (accounts?.length) return `已登录 · ${accounts.length} 个账号`;
  if (hud?.status === "未登录") return "未登录";
  if (status?.webSignIn?.sites.some((site) => site.signedIn))
    return "已登录额度网站";
  if (status?.configured) return "已配置凭据";
  if (
    hud?.windows.some(
      (window) => window.observedAt && window.status !== "stale",
    ) ||
    hud?.balances.length
  )
    return "已读取账号额度";
  if (hud?.status === "读取失败" || status?.status === "error")
    return "登录状态暂不可用";
  if (status?.webSignIn?.sites.length) return "额度网站未登录";
  if (status?.status === "loading") return "正在读取登录状态";
  return "登录状态未知";
}

function quotaLabel(
  snapshot: Snapshot | null,
  providerId: string,
  hud?: HudAgent,
) {
  const candidates = [
    hud?.fiveHour,
    hud?.weekly,
    ...(hud?.windows ?? []),
    ...(snapshot?.quotas.filter((window) => window.vendor === providerId) ??
      []),
  ];
  const seen = new Set<string>();
  const labels = [];
  for (const window of candidates) {
    if (!window || window.usedPercent == null || window.status === "stale")
      continue;
    const label =
      window.windowDurationSeconds === 18_000
        ? "5h"
        : window.windowDurationSeconds === 604_800
          ? "周"
          : window.shortLabel || window.name;
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(`${label} ${Math.round(window.usedPercent)}%`);
    if (labels.length === 2) break;
  }
  return labels.join(" · ");
}

export function MemberCard({
  member,
  apiKeyEntry,
  isSupervisor,
  groupOverrides,
  callbacks,
  dispatch,
  readers,
  snapshot,
  hud,
  onOpenUsage,
  memberAccounts,
  active,
}: {
  member: AgentProfile | ReaderMember;
  apiKeyEntry?: ApiKeyEntry;
  isSupervisor: boolean;
  groupOverrides: readonly GroupOverride[];
  callbacks: ExtensionsCallbacks;
  dispatch: DispatchSettingsState;
  readers: ReturnType<typeof useAccountReaders>;
  snapshot: Snapshot | null;
  hud: HudData;
  onOpenUsage: (target: UsageTarget) => void;
  memberAccounts: MemberAccountSettings;
  active: boolean;
}) {
  const t = useT();
  const { pending, error, perform } = usePerform();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const agent = typeof member === "string" ? undefined : member;
  const modelQuery = useAgentModels(agent, open || agent?.id === "codex");
  const id = typeof member === "string" ? member : member.id;
  const api = agent?.source.kind === "api-key" ? agent.source : undefined;
  const local = agent?.source.kind === "local" ? agent.source : undefined;
  const reader = !api ? readerById[id] : undefined;
  const name =
    agent?.name ??
    (id === "grok-bot" ? readerNames.grokBot : readerNames.deepseek);
  const providerId =
    id === "claude-code" ? "claude" : id === "grok-cli" ? "grok-bot" : id;
  const hudAgent = !api
    ? hud?.agents.find((candidate) => candidate.id === providerId)
    : undefined;
  const reading =
    reader && reader !== "claude" && !readers.settings?.[reader]
      ? undefined
      : hudAgent;
  const provider = snapshot?.providers.find(
    (item) => item.id === providerId || item.id === id,
  );
  const client = snapshot?.clients?.find((item) => item.id === id);
  const status = agent
    ? AGENT_STATUS_META[agent.status].label
    : hudAgent || provider?.discovery?.installed || client?.detected
      ? "已检测到"
      : "未检测到";
  const login = api
    ? apiKeyEntry
      ? "已配置凭据"
      : "凭据状态未知"
    : signInLabel(snapshot, providerId, reading);
  const quota = api ? "" : quotaLabel(snapshot, providerId, reading);
  const overrideGroups = countGroupsOverridingAgent(groupOverrides, id);
  const live = local
    ? dispatch.view?.settings.agents[local.tool]?.live
    : undefined;

  return (
    <article
      className="constella-ext__card constella-members__card"
      data-status={agent?.status}
    >
      <button
        type="button"
        className="constella-members__summary"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        onClick={() => setOpen(!open)}
      >
        <span className="constella-ext__card-head">
          <strong className="constella-ext__card-name">{name}</strong>
          <span className="constella-ext__meta-chip">
            {api ? "API Key" : "本机"}
          </span>
          {isSupervisor && (
            <span className="constella-ext__supervisor-tag">主管</span>
          )}
        </span>
        <span className="constella-members__details-label">
          详情 <ChevronDown size={14} aria-hidden="true" />
        </span>
      </button>
      <div className="constella-ext__card-tags">
        <span>{status}</span>
        <span>{login}</span>
        {local?.version && <span>v{local.version}</span>}
      </div>
      {agent && (
        <div className="constella-ext__card-tags">
          <span className="constella-ext__meta-chip">
            {formatModelLabel(agent, agent.model)}
          </span>
          <span className="constella-ext__meta-chip">
            思考：
            {agent.thinkingCapability.supported
              ? thinkingLabel(
                  resolveThinkingEffort(
                    agent.thinkingEffort,
                    modelThinkingSettings(
                      agent,
                      agent.model,
                      modelQuery.modelOptions,
                    ).thinkingCapability,
                  ),
                )
              : "随模型选"}
          </span>
          {overrideGroups > 0 && <span>在 {overrideGroups} 个群里有覆盖</span>}
        </div>
      )}
      {agent?.statusMessage && (
        <p className="constella-ext__card-desc">{agent.statusMessage}</p>
      )}
      <button
        type="button"
        className="constella-ext__link-btn constella-members__usage"
        aria-label={`${name} ${quota ? `已用额度 ${quota}` : "暂无额度数据"}，查看用量`}
        onClick={() => onOpenUsage({ id: providerId, name })}
      >
        {quota ? `已用额度 ${quota}` : "暂无额度数据 · 查看用量"}
      </button>
      {reader && <AccountReaderSwitch reader={reader} state={readers} />}
      {local && (
        <label className="constella-dispatch-live">
          <input
            type="checkbox"
            role="switch"
            aria-label={`${name} 真实叫醒`}
            aria-describedby={`${detailsId}-live`}
            checked={live ?? false}
            disabled={dispatch.busy || live === undefined}
            onChange={(event) =>
              void dispatch.update({
                setLive: {
                  agent: local.tool,
                  live: event.currentTarget.checked,
                },
              })
            }
          />
          <span>真实叫醒</span>
          <small id={`${detailsId}-live`}>
            {local.tool === "opencode"
              ? "使用免费模型，服务方可能收集消息内容，请勿发送敏感信息。"
              : "开启后会启动此工具并消耗其额度。"}
          </small>
        </label>
      )}
      {open && (
        <div id={detailsId} className="constella-members__details">
          {agent ? (
            <>
              <AgentSettings
                agent={agent}
                modelQuery={modelQuery}
                onUpdateGlobal={callbacks.onUpdateAgentGlobal}
              />
              <AgentDetails
                agent={agent}
                apiKeyEntry={apiKeyEntry}
                onDeleteApiKey={callbacks.onDeleteApiKey}
              />
            </>
          ) : (
            <p className="constella-ext__info-text">
              开启额度读取后，星汇使用本机登录信息查询额度，凭据仅在本机使用。
            </p>
          )}
          {!api && snapshot && !provider && (
            <AgentAccountPaths
              t={t}
              snapshot={snapshot}
              providerId={providerId}
              action={memberAccounts.action}
              readOnly
            />
          )}
          {!api && snapshot && provider && (
            <TooltipProvider>
              {error && <Notice tone="error">{error}</Notice>}
              <AgentAccounts
                constella
                className="constella-members__accounts"
                t={t}
                snapshot={snapshot}
                source={provider}
                active={active}
                perform={perform}
                pending={pending}
                {...memberAccounts}
              />
            </TooltipProvider>
          )}
        </div>
      )}
    </article>
  );
}
