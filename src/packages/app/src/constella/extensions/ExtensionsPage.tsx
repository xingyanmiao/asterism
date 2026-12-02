import {
  AlertCircle,
  Crown,
  Key,
  Layers,
  Plus,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";
import * as React from "react";
import { displayNameForId } from "../../chat/members";
import { AddApiKeyDialog } from "./AddApiKeyDialog";
import { AgentSettings } from "./AgentSettings";
import {
  AGENT_STATUS_META,
  accentCssVar,
  agentInitials,
  countGroupsOverridingAgent,
  formatModelLabel,
  inferAccentKind,
  isAgentReady,
  resolveActiveSupervisor,
  resolveAutoSupervisor,
  thinkingLabel,
} from "./helpers";
import type {
  AgentProfile,
  ApiKeyEntry,
  ApiProviderPreset,
  ExtensionGroupRef,
  ExtensionsCallbacks,
  GroupOverride,
  SupervisorConfig,
} from "./types";
import "./extensions.css";

const NARROW_PX = 960;

export interface ExtensionsPageProps {
  agents: readonly AgentProfile[];
  apiKeys: readonly ApiKeyEntry[];
  groups: readonly ExtensionGroupRef[];
  groupOverrides: readonly GroupOverride[];
  supervisor: SupervisorConfig;
  callbacks: ExtensionsCallbacks;
  /** 受控选中 Agent ID（省略时由组件内部管理） */
  selectedAgentId?: string | null;
  onSelectAgent?: (agentId: string | null) => void;
  /** 非受控初始选中 Agent ID（默认选中首位） */
  defaultSelectedAgentId?: string | null;
  /** 设置面板初始作用域，默认 "global"，也可传入群 ID 方便预览群覆盖 */
  initialSettingsScope?: "global" | string;
  /** 可覆盖弹窗中的服务商预设列表 */
  providerPresets?: readonly ApiProviderPreset[];
  /** 强制启用深色 token */
  dark?: boolean;
  className?: string;
  settingsView?: boolean;
  globalSettings?: React.ReactNode;
}

function ConstellaMark() {
  return (
    <svg
      className="constella-ext__brand-mark"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 1.5L9.55 6.45L14.5 8L9.55 9.55L8 14.5L6.45 9.55L1.5 8L6.45 6.45L8 1.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function ExtensionsPage({
  agents,
  apiKeys,
  groups,
  groupOverrides,
  supervisor,
  callbacks,
  selectedAgentId: selectedProp,
  onSelectAgent,
  defaultSelectedAgentId,
  initialSettingsScope = "global",
  providerPresets,
  dark = false,
  className,
  settingsView = false,
  globalSettings,
}: ExtensionsPageProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [settingsScope, setSettingsScope] = React.useState<"global" | string>(
    initialSettingsScope,
  );

  const [selectedInternal, setSelectedInternal] = React.useState<string | null>(
    () => defaultSelectedAgentId ?? agents[0]?.id ?? null,
  );

  const rawSelectedId =
    selectedProp !== undefined ? selectedProp : selectedInternal;

  const selectedAgent = React.useMemo(() => {
    if (rawSelectedId) {
      const exact = agents.find((a) => a.id === rawSelectedId);
      if (exact) return exact;
    }
    return narrow ? null : (agents[0] ?? null);
  }, [agents, rawSelectedId, narrow]);

  React.useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? el.clientWidth;
      setNarrow(w < NARROW_PX);
    });
    ro.observe(el);
    setNarrow(el.clientWidth < NARROW_PX);
    return () => ro.disconnect();
  }, []);

  const selectAgent = React.useCallback(
    (id: string) => {
      onSelectAgent?.(id);
      if (selectedProp === undefined) {
        setSelectedInternal(id);
      }
      if (narrow) {
        setDrawerOpen(true);
      }
    },
    [onSelectAgent, selectedProp, narrow],
  );

  const localAgents = React.useMemo(
    () => agents.filter((a) => a.source.kind === "local"),
    [agents],
  );
  const apiAgents = React.useMemo(
    () => agents.filter((a) => a.source.kind === "api-key"),
    [agents],
  );

  const apiKeyMap = React.useMemo(
    () => new Map(apiKeys.map((k) => [k.id, k])),
    [apiKeys],
  );

  const readyAgents = agents.filter(isAgentReady);

  const activeSupervisor = React.useMemo(
    () => resolveActiveSupervisor(supervisor, agents),
    [supervisor, agents],
  );
  const autoResolved = React.useMemo(
    () => resolveAutoSupervisor(agents),
    [agents],
  );

  const handleSupervisorMode = (mode: "auto" | "manual") => {
    if (mode === "auto") {
      callbacks.onChangeSupervisor({
        mode: "auto",
        resolvedAgentId: autoResolved?.id ?? null,
      });
      return;
    }
    const fallbackId =
      readyAgents.find((agent) => agent.id === activeSupervisor?.id)?.id ??
      readyAgents[0]?.id;
    if (!fallbackId) return;
    callbacks.onChangeSupervisor({
      mode: "manual",
      agentId: fallbackId,
    });
  };

  const handleManualSupervisorChange = (agentId: string) => {
    callbacks.onChangeSupervisor({
      mode: "manual",
      agentId,
    });
  };

  const handleRefresh = async () => {
    if (!callbacks.onRefreshDiscovery || refreshing) return;
    setRefreshing(true);
    try {
      await callbacks.onRefreshDiscovery();
    } finally {
      setRefreshing(false);
    }
  };

  const selectedApiKey =
    selectedAgent?.source.kind === "api-key"
      ? apiKeyMap.get(selectedAgent.source.keyId)
      : undefined;

  const rootClass = [
    "constella-ext",
    dark ? "constella-ext--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const renderAgentCard = (agent: AgentProfile) => {
    const selected = selectedAgent?.id === agent.id;
    const isSup = activeSupervisor?.id === agent.id;
    const statusMeta = AGENT_STATUS_META[agent.status];
    const accentKind = inferAccentKind(agent);
    const accentColor = accentCssVar(accentKind);
    const overrideGroups = countGroupsOverridingAgent(groupOverrides, agent.id);
    const keyEntry =
      agent.source.kind === "api-key"
        ? apiKeyMap.get(agent.source.keyId)
        : undefined;

    return (
      <button
        key={agent.id}
        type="button"
        className="constella-ext__card"
        data-active={selected ? "true" : "false"}
        data-status={agent.status}
        onClick={() => selectAgent(agent.id)}
      >
        <div className="constella-ext__card-head">
          <span
            className="constella-ext__avatar"
            style={{
              background: `color-mix(in srgb, ${accentColor} 14%, var(--ext-card))`,
              color: accentColor,
              borderColor: `color-mix(in srgb, ${accentColor} 30%, transparent)`,
            }}
            aria-hidden="true"
          >
            {agentInitials(agent.name)}
          </span>
          <div className="constella-ext__card-title-block">
            <div className="constella-ext__card-name-row">
              <span className="constella-ext__card-name">{agent.name}</span>
              {isSup ? (
                <span className="constella-ext__supervisor-tag">
                  <Crown size={10} aria-hidden="true" />
                  主管
                </span>
              ) : null}
            </div>
            <div className="constella-ext__card-sub">
              {agent.source.kind === "local" ? (
                <>
                  <span>{agent.source.tool}</span>
                  {agent.source.version ? (
                    <span>· v{agent.source.version}</span>
                  ) : null}
                </>
              ) : (
                <>
                  <span>{agent.source.providerName}</span>
                  {keyEntry ? (
                    <code className="constella-ext__last4">
                      •••• {keyEntry.lastFour}
                    </code>
                  ) : null}
                </>
              )}
            </div>
          </div>
          <span
            className="constella-ext__status-pill"
            data-tone={statusMeta.tone}
          >
            <span className="constella-ext__status-dot" aria-hidden="true" />
            {statusMeta.label}
          </span>
        </div>

        <p
          className="constella-ext__card-desc"
          data-error={agent.status === "key-invalid" ? "true" : "false"}
        >
          {agent.status === "key-invalid" && agent.statusMessage
            ? agent.statusMessage
            : agent.roleDescription || "尚未填写分工说明"}
        </p>

        <div className="constella-ext__card-tags">
          <span className="constella-ext__meta-chip constella-ext__meta-chip--mono">
            {formatModelLabel(agent, agent.model)}
          </span>
          <span
            className="constella-ext__meta-chip"
            data-muted={!agent.thinkingCapability.supported ? "true" : "false"}
          >
            思考：
            {agent.thinkingCapability.supported
              ? thinkingLabel(agent.thinkingEffort)
              : "不支持"}
          </span>
          {overrideGroups > 0 ? (
            <span className="constella-ext__meta-chip constella-ext__meta-chip--brand">
              <Layers size={10} aria-hidden="true" />
              {overrideGroups} 个群覆盖
            </span>
          ) : null}
        </div>
      </button>
    );
  };

  return (
    <div ref={rootRef} className={rootClass} data-slot="extensions-page">
      {/* 52px 统一磨砂顶栏 */}
      <header className="constella-ext__header">
        <div className="constella-ext__header-left">
          <ConstellaMark />
          <div className="constella-ext__header-title">
            {settingsView ? "全局设置" : "星汇 · 拓展"}
          </div>
          <span className="constella-ext__header-count">
            已检测到 {readyAgents.length} / {agents.length}
          </span>
        </div>
        <div className="constella-ext__header-actions">
          {callbacks.onRefreshDiscovery ? (
            <button
              type="button"
              className="constella-ext__btn constella-ext__btn--ghost"
              disabled={refreshing}
              onClick={handleRefresh}
              title="重新检测本机工具"
            >
              <RefreshCw
                size={14}
                className={refreshing ? "constella-ext__spin" : ""}
                aria-hidden="true"
              />
              <span>{refreshing ? "检测中…" : "重新检测"}</span>
            </button>
          ) : null}
          {!settingsView && (
            <button
              type="button"
              className="constella-ext__btn constella-ext__btn--primary"
              onClick={() => setDialogOpen(true)}
            >
              <Plus size={14} aria-hidden="true" />
              <span>接入新 Agent</span>
            </button>
          )}
        </div>
      </header>

      {/* 主体两栏：左列表 + 右设置面板（窄屏自动切换为抽屉） */}
      <div
        className="constella-ext__workspace"
        data-narrow={narrow ? "true" : "false"}
      >
        <div className="constella-ext__scroll constella-ext__main">
          <div className="constella-ext__main-inner">
            {globalSettings}
            {/* 顶部「默认主管」卡片 */}
            <section
              className="constella-ext__supervisor-card"
              aria-label="默认主管设置"
              data-slot="supervisor-card"
            >
              <div className="constella-ext__supervisor-left">
                <div
                  className="constella-ext__supervisor-icon"
                  aria-hidden="true"
                >
                  <Crown size={18} />
                </div>
                <div className="constella-ext__supervisor-copy">
                  <div className="constella-ext__supervisor-title-row">
                    <h2 className="constella-ext__supervisor-title">
                      默认主管
                    </h2>
                    {activeSupervisor ? (
                      <span className="constella-ext__supervisor-live">
                        <span
                          className="constella-ext__supervisor-dot"
                          style={{
                            background: accentCssVar(
                              inferAccentKind(activeSupervisor),
                            ),
                          }}
                          aria-hidden="true"
                        />
                        当前选择：{activeSupervisor.name}
                        {!isAgentReady(activeSupervisor) && "（未检测到）"}
                      </span>
                    ) : (
                      <span className="constella-ext__supervisor-warn">
                        <AlertCircle size={12} aria-hidden="true" />
                        未找到可用主管
                      </span>
                    )}
                  </div>
                  <p className="constella-ext__supervisor-desc">
                    {supervisor.mode === "auto"
                      ? "自动规则：本机已安装 Claude Code 时优先设为默认主管，未安装则自动回退 Codex CLI。"
                      : "已切换为手动指定模式；你可随时指定任意一个已接入的 Agent 负责分工与汇总。"}
                  </p>
                </div>
              </div>

              <div className="constella-ext__supervisor-controls">
                <div
                  className="constella-ext__seg"
                  role="tablist"
                  aria-label="主管选择方式"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={supervisor.mode === "auto"}
                    className="constella-ext__seg-btn"
                    data-active={supervisor.mode === "auto" ? "true" : "false"}
                    onClick={() => handleSupervisorMode("auto")}
                  >
                    自动选择
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={supervisor.mode === "manual"}
                    className="constella-ext__seg-btn"
                    data-active={
                      supervisor.mode === "manual" ? "true" : "false"
                    }
                    disabled={readyAgents.length === 0}
                    onClick={() => handleSupervisorMode("manual")}
                  >
                    手动指定
                  </button>
                </div>

                {supervisor.mode === "manual" ? (
                  <div className="constella-ext__select-wrap constella-ext__supervisor-select">
                    <select
                      className="constella-ext__select constella-ext__select--compact"
                      aria-label="选择默认主管 Agent"
                      value={supervisor.agentId}
                      onChange={(e) =>
                        handleManualSupervisorChange(e.target.value)
                      }
                    >
                      {!readyAgents.some(
                        (a) => a.id === supervisor.agentId,
                      ) && (
                        <option value={supervisor.agentId} disabled>
                          {displayNameForId(
                            supervisor.agentId,
                            activeSupervisor?.name,
                          )}
                          （未检测到）
                        </option>
                      )}
                      {readyAgents.map((a) => {
                        const meta = AGENT_STATUS_META[a.status];
                        return (
                          <option key={a.id} value={a.id}>
                            {meta.ready ? a.name : `${a.name}（${meta.label}）`}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ) : null}
              </div>
            </section>

            {/* 分组一：本机官方工具 */}
            <section
              className="constella-ext__section"
              aria-label="本机官方工具"
            >
              <div className="constella-ext__section-head">
                <div className="constella-ext__section-title">
                  <Terminal size={14} aria-hidden="true" />
                  <h3>本机官方工具</h3>
                  <span className="constella-ext__section-count">
                    {localAgents.length}
                  </span>
                </div>
                <span className="constella-ext__compliance-badge">
                  <Shield size={11} aria-hidden="true" />
                  本机发现
                </span>
              </div>

              {localAgents.length === 0 ? (
                <div className="constella-ext__empty-card">
                  暂未发现本机官方 CLI，安装 Claude Code / Codex
                  等工具后点右上「重新检测」。
                </div>
              ) : (
                <div className="constella-ext__card-grid">
                  {localAgents.map(renderAgentCard)}
                </div>
              )}
            </section>

            {/* 分组二：API Key 接入 */}
            {!settingsView && (
              <section
                className="constella-ext__section"
                aria-label="API Key 接入"
              >
                <div className="constella-ext__section-head">
                  <div className="constella-ext__section-title">
                    <Key size={14} aria-hidden="true" />
                    <h3>API Key 接入</h3>
                    <span className="constella-ext__section-count">
                      {apiAgents.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="constella-ext__link-btn"
                    onClick={() => setDialogOpen(true)}
                  >
                    <Plus size={12} aria-hidden="true" />
                    添加密钥
                  </button>
                </div>

                {apiAgents.length === 0 ? (
                  <button
                    type="button"
                    className="constella-ext__empty-cta"
                    onClick={() => setDialogOpen(true)}
                  >
                    <span
                      className="constella-ext__empty-cta-icon"
                      aria-hidden="true"
                    >
                      <Key size={18} />
                    </span>
                    <span className="constella-ext__empty-cta-title">
                      接入自定义 API Key 模型
                    </span>
                    <span className="constella-ext__empty-cta-sub">
                      支持 DeepSeek、通义千问、OpenAI 等；密钥仅存本机 macOS
                      钥匙串，按量计费由你承担
                    </span>
                  </button>
                ) : (
                  <div className="constella-ext__card-grid">
                    {apiAgents.map(renderAgentCard)}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>

        {/* 宽屏右侧常驻设置面板 */}
        {!narrow ? (
          <div className="constella-ext__detail-slot">
            {selectedAgent ? (
              <AgentSettings
                agent={selectedAgent}
                {...(selectedApiKey ? { apiKeyEntry: selectedApiKey } : {})}
                groups={groups}
                groupOverrides={groupOverrides}
                isSupervisor={activeSupervisor?.id === selectedAgent.id}
                scope={settingsScope}
                onScopeChange={setSettingsScope}
                onUpdateGlobal={callbacks.onUpdateAgentGlobal}
                onUpdateGroupOverride={callbacks.onUpdateGroupOverride}
                onResetGroupOverride={callbacks.onResetGroupOverride}
                onDeleteApiKey={callbacks.onDeleteApiKey}
              />
            ) : (
              <div className="constella-ext__detail-empty">
                <span
                  className="constella-ext__empty-cta-icon"
                  aria-hidden="true"
                >
                  <SlidersHorizontal size={20} />
                </span>
                <div className="constella-ext__empty-cta-title">
                  选择一个 Agent 进行配置
                </div>
                <div className="constella-ext__empty-cta-sub">
                  可设置全局默认模型、思考强度与分工说明
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* 窄屏右滑抽屉设置面板 */}
        {narrow && drawerOpen && selectedAgent ? (
          <>
            <button
              type="button"
              className="constella-ext__drawer-backdrop"
              aria-label="关闭设置面板"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="constella-ext__drawer">
              <AgentSettings
                agent={selectedAgent}
                {...(selectedApiKey ? { apiKeyEntry: selectedApiKey } : {})}
                groups={groups}
                groupOverrides={groupOverrides}
                isSupervisor={activeSupervisor?.id === selectedAgent.id}
                scope={settingsScope}
                onScopeChange={setSettingsScope}
                onUpdateGlobal={callbacks.onUpdateAgentGlobal}
                onUpdateGroupOverride={callbacks.onUpdateGroupOverride}
                onResetGroupOverride={callbacks.onResetGroupOverride}
                onDeleteApiKey={callbacks.onDeleteApiKey}
                onClose={() => setDrawerOpen(false)}
              />
            </div>
          </>
        ) : null}
      </div>

      <AddApiKeyDialog
        open={!settingsView && dialogOpen}
        saveDisabled
        onClose={() => setDialogOpen(false)}
        onSubmit={callbacks.onAddApiKey}
        dark={dark}
        {...(providerPresets ? { presets: providerPresets } : {})}
      />
    </div>
  );
}
