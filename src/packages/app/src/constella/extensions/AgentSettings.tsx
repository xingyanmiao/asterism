import { invoke } from "@tauri-apps/api/core";
import {
  AlertCircle,
  AlertTriangle,
  Crown,
  Globe,
  Info,
  Key,
  Lock,
  RotateCcw,
  Shield,
  Terminal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import * as React from "react";
import { formatModelOption, resolveAgentFields } from "../agent-settings";
import {
  AGENT_STATUS_META,
  THINKING_LEVELS,
  accentCssVar,
  agentInitials,
  countOverriddenFields,
  findGroupOverride,
  formatShortDate,
  inferAccentKind,
} from "./helpers";
import type {
  AgentGlobalPatch,
  AgentOverrideFields,
  AgentProfile,
  ApiKeyEntry,
  ExtensionGroupRef,
  GroupOverride,
  ModelOption,
  ThinkingEffort,
} from "./types";

export interface AgentSettingsProps {
  agent: AgentProfile;
  /** 当 source.kind === "api-key" 时对应的钥匙串脱敏记录 */
  apiKeyEntry?: ApiKeyEntry;
  /** 可选群列表（用于“全局默认 / 某个群”覆盖切换） */
  groups: readonly ExtensionGroupRef[];
  /** 当前所有群覆盖记录 */
  groupOverrides: readonly GroupOverride[];
  /** 是否为当前生效主管 */
  isSupervisor?: boolean;
  /** 受控作用域："global" 或某个 groupId */
  scope?: "global" | string;
  /** 非受控初始作用域 */
  defaultScope?: "global" | string;
  fixedGroup?: ExtensionGroupRef;
  onScopeChange?: (scope: "global" | string) => void;
  onUpdateGlobal: (agentId: string, patch: AgentGlobalPatch) => void;
  onUpdateGroupOverride: (
    groupId: string,
    agentId: string,
    overrides: AgentOverrideFields,
  ) => void;
  onResetGroupOverride: (groupId: string, agentId: string) => void;
  onDeleteApiKey?: (keyId: string) => void | Promise<void>;
  /** 窄屏抽屉模式下的关闭按钮回调 */
  onClose?: () => void;
}

export function AgentSettings({
  agent,
  apiKeyEntry,
  groups,
  groupOverrides,
  isSupervisor = false,
  scope: scopeProp,
  defaultScope = "global",
  fixedGroup,
  onScopeChange,
  onUpdateGlobal,
  onUpdateGroupOverride,
  onResetGroupOverride,
  onDeleteApiKey,
  onClose,
}: AgentSettingsProps) {
  const [scopeInternal, setScopeInternal] = React.useState<"global" | string>(
    defaultScope,
  );
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deletingKey, setDeletingKey] = React.useState(false);

  const rawScope = scopeProp ?? scopeInternal;
  const isGroupScope =
    Boolean(fixedGroup) ||
    (rawScope !== "global" && groups.some((g) => g.id === rawScope));
  const activeScope: "global" | string =
    fixedGroup?.id ?? (isGroupScope ? rawScope : "global");
  const activeGroup =
    fixedGroup ??
    (isGroupScope ? groups.find((g) => g.id === activeScope) : undefined);

  const setScope = React.useCallback(
    (next: "global" | string) => {
      onScopeChange?.(next);
      if (scopeProp === undefined) {
        setScopeInternal(next);
      }
    },
    [onScopeChange, scopeProp],
  );

  // 切换选中的 Agent 时收起删除二次确认
  React.useEffect(() => {
    setConfirmDelete(false);
    setDeletingKey(false);
  }, [agent.id]);

  const currentOverrides = React.useMemo(
    () =>
      isGroupScope
        ? findGroupOverride(groupOverrides, activeScope, agent.id)
        : undefined,
    [isGroupScope, groupOverrides, activeScope, agent.id],
  );

  const overriddenCount = countOverriddenFields(currentOverrides);

  const modelOverridden = isGroupScope && currentOverrides?.model !== undefined;
  const roleOverridden =
    isGroupScope && currentOverrides?.roleDescription !== undefined;
  const thinkingOverridden =
    isGroupScope && currentOverrides?.thinkingEffort !== undefined;

  const effective = resolveAgentFields(
    { model: agent.model, roleDescription: agent.roleDescription },
    agent.thinkingEffort ? { thinkingEffort: agent.thinkingEffort } : undefined,
    currentOverrides,
  );
  const effectiveModel = effective.model ?? "";
  const effectiveRole = effective.roleDescription ?? "";
  const effectiveThinking = agent.thinkingCapability.supported
    ? (effective.thinkingEffort ?? null)
    : null;

  // 本地草稿用于多行分工说明，避免中文输入法组合阶段频繁触发持久化写入
  const [roleDraft, setRoleDraft] = React.useState(effectiveRole);
  const [customModel, setCustomModel] = React.useState(false);

  React.useEffect(() => {
    setRoleDraft(effectiveRole);
    setCustomModel(false);
  }, [agent.id, activeScope, effectiveRole]);

  const modelId = React.useId();

  const roleDirty = roleDraft !== effectiveRole;

  const statusMeta = AGENT_STATUS_META[agent.status];
  const accentKind = inferAccentKind(agent);
  const accentColor = accentCssVar(accentKind);

  const groupsWithOverrides = React.useMemo(() => {
    const out: Array<{ group: ExtensionGroupRef; count: number }> = [];
    for (const g of groups) {
      const ov = findGroupOverride(groupOverrides, g.id, agent.id);
      const n = countOverriddenFields(ov);
      if (n > 0) {
        out.push({ group: g, count: n });
      }
    }
    return out;
  }, [groups, groupOverrides, agent.id]);

  const localTool = agent.source.kind === "local" ? agent.source.tool : null;
  const [modelQuery, setModelQuery] = React.useState<{
    tool: NonNullable<typeof localTool>;
    models?: ModelOption[];
    error?: string;
  }>();
  const requestId = React.useRef(0);
  const loadModels = React.useCallback(
    (refresh: boolean) => {
      if (!localTool) return;
      const id = ++requestId.current;
      setModelQuery({ tool: localTool });
      void invoke<ModelOption[]>("constella_agent_models", {
        agent: localTool,
        refresh,
      }).then(
        (models) => {
          if (id === requestId.current)
            setModelQuery({ tool: localTool, models });
        },
        (error: unknown) => {
          if (id === requestId.current) {
            setModelQuery({
              tool: localTool,
              error:
                typeof error === "string" ? error : "暂时无法读取可用模型。",
            });
          }
        },
      );
    },
    [localTool],
  );

  React.useEffect(() => {
    loadModels(false);
    return () => {
      requestId.current += 1;
    };
  }, [loadModels]);

  const currentQuery = modelQuery?.tool === localTool ? modelQuery : undefined;
  const loadingModels =
    localTool !== null && !currentQuery?.models && !currentQuery?.error;
  const modelOptions = localTool
    ? (currentQuery?.models ?? [])
    : agent.availableModels;
  const savedModelMissing =
    effectiveModel &&
    !modelOptions.some((model) => model.id === effectiveModel);

  const commitOverride = React.useCallback(
    (nextPartial: AgentOverrideFields) => {
      if (!isGroupScope) return;
      const merged: AgentOverrideFields = {
        ...currentOverrides,
        ...nextPartial,
      };
      onUpdateGroupOverride(activeScope, agent.id, merged);
    },
    [isGroupScope, currentOverrides, agent, activeScope, onUpdateGroupOverride],
  );

  const handleModelChange = (nextModel: string) => {
    if (isGroupScope) {
      if (nextModel) commitOverride({ model: nextModel });
    } else {
      onUpdateGlobal(agent.id, { model: nextModel });
    }
  };

  const handleResetModel = () => {
    if (!isGroupScope) return;
    const next: AgentOverrideFields = {
      ...(currentOverrides?.roleDescription !== undefined
        ? { roleDescription: currentOverrides.roleDescription }
        : {}),
      ...(currentOverrides?.thinkingEffort !== undefined
        ? { thinkingEffort: currentOverrides.thinkingEffort }
        : {}),
    };
    onUpdateGroupOverride(activeScope, agent.id, next);
  };

  const handleThinkingChange = (nextEffort: ThinkingEffort) => {
    if (!agent.thinkingCapability.supported) return;
    if (isGroupScope) {
      commitOverride({ thinkingEffort: nextEffort });
    } else {
      onUpdateGlobal(agent.id, { thinkingEffort: nextEffort });
    }
  };

  const handleResetThinking = () => {
    if (!isGroupScope) return;
    const next: AgentOverrideFields = {
      ...(currentOverrides?.model !== undefined
        ? { model: currentOverrides.model }
        : {}),
      ...(currentOverrides?.roleDescription !== undefined
        ? { roleDescription: currentOverrides.roleDescription }
        : {}),
    };
    onUpdateGroupOverride(activeScope, agent.id, next);
  };

  const commitRoleDraft = React.useCallback(() => {
    if (roleDraft === effectiveRole) return;
    if (isGroupScope) {
      commitOverride({ roleDescription: roleDraft });
    } else {
      onUpdateGlobal(agent.id, { roleDescription: roleDraft });
    }
  }, [
    roleDraft,
    effectiveRole,
    isGroupScope,
    commitOverride,
    onUpdateGlobal,
    agent.id,
  ]);

  const handleResetRole = () => {
    if (!isGroupScope) return;
    setRoleDraft(agent.roleDescription);
    const next: AgentOverrideFields = {
      ...(currentOverrides?.model !== undefined
        ? { model: currentOverrides.model }
        : {}),
      ...(currentOverrides?.thinkingEffort !== undefined
        ? { thinkingEffort: currentOverrides.thinkingEffort }
        : {}),
    };
    onUpdateGroupOverride(activeScope, agent.id, next);
  };

  const handleSwitchToGroupMode = () => {
    if (groups.length === 0) return;
    const preferred = groupsWithOverrides[0]?.group.id ?? groups[0]?.id;
    if (preferred) {
      setScope(preferred);
    }
  };

  const handleDeleteKeyConfirm = async () => {
    if (agent.source.kind !== "api-key" || !onDeleteApiKey || deletingKey) {
      return;
    }
    setDeletingKey(true);
    try {
      await onDeleteApiKey(agent.source.keyId);
      setConfirmDelete(false);
    } finally {
      setDeletingKey(false);
    }
  };

  const supportedLevels = agent.thinkingCapability.supportedLevels;
  const isLevelAllowed = (level: ThinkingEffort): boolean => {
    if (!agent.thinkingCapability.supported) return false;
    if (!supportedLevels) return true;
    return supportedLevels.includes(level);
  };

  return (
    <aside
      className="constella-ext__detail-root"
      aria-label={`${agent.name} 设置`}
      data-slot="agent-settings"
    >
      {/* 顶部 Agent 摘要栏 */}
      <div className="constella-ext__detail-header">
        <span
          className="constella-ext__avatar constella-ext__avatar--lg"
          style={{
            background: `color-mix(in srgb, ${accentColor} 15%, var(--ext-card))`,
            color: accentColor,
            borderColor: `color-mix(in srgb, ${accentColor} 32%, transparent)`,
          }}
          aria-hidden="true"
        >
          {agentInitials(agent.name)}
        </span>
        <div className="constella-ext__detail-heading">
          <div className="constella-ext__detail-name-row">
            <h3 className="constella-ext__detail-name">{agent.name}</h3>
            {isSupervisor ? (
              <span className="constella-ext__supervisor-tag">
                <Crown size={11} aria-hidden="true" />
                主管
              </span>
            ) : null}
          </div>
          <div className="constella-ext__detail-meta-row">
            <span
              className="constella-ext__status-pill"
              data-tone={statusMeta.tone}
            >
              <span className="constella-ext__status-dot" aria-hidden="true" />
              {statusMeta.label}
            </span>
            <span className="constella-ext__source-chip">
              {agent.source.kind === "local" ? (
                <>
                  <Terminal size={11} aria-hidden="true" />
                  {agent.source.tool}
                  {agent.source.version ? ` v${agent.source.version}` : ""}
                </>
              ) : (
                <>
                  <Key size={11} aria-hidden="true" />
                  {agent.source.providerName}
                  {apiKeyEntry ? ` · •••• ${apiKeyEntry.lastFour}` : ""}
                </>
              )}
            </span>
          </div>
        </div>
        {onClose ? (
          <button
            type="button"
            className="constella-ext__icon-btn"
            aria-label="关闭设置面板"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        ) : null}
      </div>

      {/* 可滚动表单区 */}
      <div className="constella-ext__scroll constella-ext__detail-body">
        {/* 状态提示横幅（未安装 / 未登录 / 密钥无效） */}
        {agent.statusMessage ? (
          <div
            className={`constella-ext__callout ${
              agent.status === "key-invalid"
                ? "constella-ext__callout--danger"
                : agent.status === "not-logged-in"
                  ? "constella-ext__callout--warn"
                  : "constella-ext__callout--muted"
            }`}
            role="status"
          >
            <span className="constella-ext__callout-icon" aria-hidden="true">
              {agent.status === "key-invalid" ? (
                <AlertCircle size={15} />
              ) : agent.status === "not-logged-in" ? (
                <AlertTriangle size={15} />
              ) : (
                <Info size={15} />
              )}
            </span>
            <div className="constella-ext__callout-desc">
              {agent.statusMessage}
            </div>
          </div>
        ) : null}

        {/* 作用域切换：全局默认 / 某个群 */}
        <section className="constella-ext__scope-box" aria-label="配置作用域">
          {!fixedGroup && (
            <div className="constella-ext__scope-top">
              <div
                className="constella-ext__seg constella-ext__seg--full"
                role="tablist"
                aria-label="配置层级"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isGroupScope}
                  className="constella-ext__seg-btn"
                  data-active={!isGroupScope ? "true" : "false"}
                  onClick={() => setScope("global")}
                >
                  <Globe size={12} aria-hidden="true" />
                  全局默认
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isGroupScope}
                  className="constella-ext__seg-btn"
                  data-active={isGroupScope ? "true" : "false"}
                  disabled={groups.length === 0}
                  onClick={handleSwitchToGroupMode}
                >
                  <Users size={12} aria-hidden="true" />
                  按群覆盖
                  {groupsWithOverrides.length > 0 ? (
                    <span className="constella-ext__seg-count">
                      {groupsWithOverrides.length}
                    </span>
                  ) : null}
                </button>
              </div>
            </div>
          )}

          {isGroupScope ? (
            <div className="constella-ext__scope-group-bar">
              <div className="constella-ext__scope-select-row">
                {!fixedGroup && (
                  <div className="constella-ext__select-wrap constella-ext__select-wrap--flex">
                    <select
                      className="constella-ext__select constella-ext__select--compact"
                      aria-label="选择要覆盖的群"
                      value={activeScope}
                      onChange={(e) => setScope(e.target.value)}
                    >
                      {groups.map((g) => {
                        const cnt = countOverriddenFields(
                          findGroupOverride(groupOverrides, g.id, agent.id),
                        );
                        return (
                          <option key={g.id} value={g.id}>
                            {cnt > 0 ? `${g.name}（已覆盖 ${cnt} 项）` : g.name}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
                {overriddenCount > 0 ? (
                  <button
                    type="button"
                    className="constella-ext__link-btn"
                    onClick={() => onResetGroupOverride(activeScope, agent.id)}
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    全部恢复默认
                  </button>
                ) : null}
              </div>
              <div className="constella-ext__scope-note">
                仅保存显式覆盖，其余字段自动沿用默认。
              </div>
            </div>
          ) : groupsWithOverrides.length > 0 ? (
            <div className="constella-ext__scope-summary">
              <span className="constella-ext__scope-summary-text">
                已有群单独覆盖此 Agent：
              </span>
              <div className="constella-ext__scope-chips">
                {groupsWithOverrides.map(({ group, count }) => (
                  <button
                    key={group.id}
                    type="button"
                    className="constella-ext__override-jump"
                    onClick={() => setScope(group.id)}
                  >
                    {group.name} · {count} 项
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        {/* 字段 1：模型选择 */}
        <div className="constella-ext__field">
          <div className="constella-ext__label-row">
            <label
              className="constella-ext__label"
              htmlFor="constella-agent-model"
            >
              模型
            </label>
            {isGroupScope ? (
              modelOverridden ? (
                <div className="constella-ext__field-state">
                  <span className="constella-ext__override-tag">已覆盖</span>
                  <button
                    type="button"
                    className="constella-ext__mini-reset"
                    onClick={handleResetModel}
                  >
                    恢复默认
                  </button>
                </div>
              ) : (
                <span className="constella-ext__inherit-tag">沿用默认</span>
              )
            ) : null}
            {localTool && (
              <button
                type="button"
                className="constella-ext__mini-reset"
                disabled={loadingModels}
                onClick={() => loadModels(true)}
              >
                刷新
              </button>
            )}
          </div>
          <div
            className="constella-ext__select-wrap"
            data-inherited={isGroupScope && !modelOverridden ? "true" : "false"}
          >
            <select
              id="constella-agent-model"
              className="constella-ext__select"
              value={customModel ? "custom" : `model:${effectiveModel}`}
              onChange={(e) => {
                if (e.target.value === "custom") {
                  setCustomModel(true);
                  return;
                }
                setCustomModel(false);
                const nextModel = e.target.value.slice("model:".length);
                if (isGroupScope && !nextModel) handleResetModel();
                else handleModelChange(nextModel);
              }}
            >
              <option
                value="model:"
                disabled={isGroupScope && !modelOverridden}
              >
                {isGroupScope && agent.model ? "沿用全局默认" : "自动检测"}
              </option>
              {savedModelMissing && (
                <option value={`model:${effectiveModel}`}>
                  {effectiveModel}
                  {loadingModels ? "" : "（不在当前列表中）"}
                </option>
              )}
              {modelOptions.map((opt) => (
                <option key={opt.id} value={`model:${opt.id}`}>
                  {formatModelOption(opt)}
                </option>
              ))}
              <option value="custom">手填模型…</option>
            </select>
          </div>
          {(loadingModels || currentQuery?.error) && (
            <div className="constella-ext__field-hint" role="status">
              {loadingModels ? "正在读取可用模型…" : currentQuery?.error}
            </div>
          )}
          {customModel && (
            <form
              className="constella-model-form"
              onSubmit={(event) => {
                event.preventDefault();
                const value = new FormData(event.currentTarget)
                  .get("model")
                  ?.toString()
                  .trim();
                if (value) {
                  handleModelChange(value);
                  setCustomModel(false);
                }
              }}
            >
              <label htmlFor={modelId}>模型 ID</label>
              <input
                id={modelId}
                name="model"
                className="constella-ext__input"
                required
              />
              <button
                type="submit"
                className="constella-ext__btn constella-ext__btn--primary"
              >
                保存模型
              </button>
            </form>
          )}
          {isGroupScope && !modelOverridden ? (
            <div className="constella-ext__field-hint">
              当前沿用全局默认模型；切换后将仅对「{activeGroup?.name}」生效。
            </div>
          ) : null}
        </div>

        {/* 字段 2：思考强度分段控件 */}
        <div className="constella-ext__field">
          <div className="constella-ext__label-row">
            <span className="constella-ext__label">思考强度</span>
            {!agent.thinkingCapability.supported ? (
              <span className="constella-ext__inherit-tag">暂不支持</span>
            ) : isGroupScope ? (
              thinkingOverridden ? (
                <div className="constella-ext__field-state">
                  <span className="constella-ext__override-tag">已覆盖</span>
                  <button
                    type="button"
                    className="constella-ext__mini-reset"
                    onClick={handleResetThinking}
                  >
                    恢复默认
                  </button>
                </div>
              ) : (
                <span className="constella-ext__inherit-tag">沿用默认</span>
              )
            ) : null}
          </div>

          <div
            className="constella-ext__effort-seg"
            role="radiogroup"
            aria-label="思考强度"
            aria-disabled={!agent.thinkingCapability.supported}
            data-disabled={
              !agent.thinkingCapability.supported ? "true" : "false"
            }
            data-inherited={
              isGroupScope &&
              agent.thinkingCapability.supported &&
              !thinkingOverridden
                ? "true"
                : "false"
            }
          >
            {THINKING_LEVELS.map((level) => {
              const allowed = isLevelAllowed(level.value);
              const selected =
                agent.thinkingCapability.supported &&
                effectiveThinking === level.value;
              return (
                <button
                  key={level.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={allowed ? level.hint : "当前工具或模型不支持此档位"}
                  className="constella-ext__effort-btn"
                  data-active={selected ? "true" : "false"}
                  disabled={!allowed}
                  onClick={() => handleThinkingChange(level.value)}
                >
                  {level.label}
                </button>
              );
            })}
          </div>

          {!agent.thinkingCapability.supported ? (
            <div className="constella-ext__field-hint constella-ext__field-hint--muted">
              <Info size={12} aria-hidden="true" />
              <span>
                {agent.thinkingCapability.unsupportedReason ??
                  "该工具或模型暂不支持调节思考强度"}
              </span>
            </div>
          ) : agent.thinkingCapability.unsupportedReason ? (
            <div className="constella-ext__field-hint">
              {agent.thinkingCapability.unsupportedReason}
            </div>
          ) : isGroupScope && !thinkingOverridden ? (
            <div className="constella-ext__field-hint">
              当前沿用全局默认；点选其他档位即可仅为本群覆盖。
            </div>
          ) : null}
        </div>

        {/* 字段 3：分工说明多行输入 */}
        <div className="constella-ext__field">
          <div className="constella-ext__label-row">
            <label
              className="constella-ext__label"
              htmlFor="constella-agent-role"
            >
              分工说明
            </label>
            <div className="constella-ext__field-state">
              {roleDirty ? (
                <button
                  type="button"
                  className="constella-ext__mini-save"
                  onMouseDown={(e) => {
                    // 防止先触发 textarea blur
                    e.preventDefault();
                  }}
                  onClick={commitRoleDraft}
                >
                  保存改动
                </button>
              ) : null}
              {isGroupScope ? (
                roleOverridden ? (
                  <>
                    <span className="constella-ext__override-tag">已覆盖</span>
                    <button
                      type="button"
                      className="constella-ext__mini-reset"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleResetRole}
                    >
                      恢复默认
                    </button>
                  </>
                ) : (
                  <span className="constella-ext__inherit-tag">沿用默认</span>
                )
              ) : null}
            </div>
          </div>

          <textarea
            id="constella-agent-role"
            className="constella-ext__textarea"
            rows={4}
            value={roleDraft}
            data-inherited={
              isGroupScope && !roleOverridden && !roleDirty ? "true" : "false"
            }
            placeholder="描述该 Agent 在星汇中的主要职责与边界（Agent 只读，不可自行修改）…"
            onChange={(e) => setRoleDraft(e.target.value)}
            onBlur={commitRoleDraft}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                commitRoleDraft();
              }
            }}
          />
          <div className="constella-ext__field-hint">
            失焦或按 ⌘↵ 自动保存；此配置存于星汇本地目录，对 Agent 只读。
          </div>
        </div>

        {/* 来源元信息与钥匙串管理 */}
        {agent.source.kind === "local" ? (
          <section className="constella-ext__info-card">
            <div className="constella-ext__info-title">
              <Shield size={13} aria-hidden="true" />
              本机官方 CLI 合规说明
            </div>
            <div className="constella-ext__info-text">
              通过原版命令行工具调用并复用你各自的本机登录，星汇不读取、保存或转发任何订阅令牌。
            </div>
            {agent.source.binaryPath ? (
              <div className="constella-ext__path-line">
                <span>路径</span>
                <code>{agent.source.binaryPath}</code>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="constella-ext__info-card">
            <div className="constella-ext__info-title">
              <Lock size={13} aria-hidden="true" />
              macOS 钥匙串凭据
            </div>
            <div className="constella-ext__kv-list">
              <div className="constella-ext__kv-row">
                <span>服务商</span>
                <strong>{agent.source.providerName}</strong>
              </div>
              {apiKeyEntry ? (
                <>
                  <div className="constella-ext__kv-row">
                    <span>密钥标识</span>
                    <code>•••• {apiKeyEntry.lastFour}</code>
                  </div>
                  <div className="constella-ext__kv-row">
                    <span>添加时间</span>
                    <span>{formatShortDate(apiKeyEntry.createdAt)}</span>
                  </div>
                </>
              ) : null}
              {agent.source.baseUrl ? (
                <div className="constella-ext__kv-row">
                  <span>接口地址</span>
                  <code className="constella-ext__kv-url">
                    {agent.source.baseUrl}
                  </code>
                </div>
              ) : null}
            </div>
            <div className="constella-ext__info-text">
              明文密钥仅存本机 macOS
              钥匙串，组件无法读取；按量计费费用由你承担。
            </div>

            {onDeleteApiKey ? (
              <div className="constella-ext__danger-zone">
                {confirmDelete ? (
                  <div className="constella-ext__confirm-row">
                    <span className="constella-ext__confirm-text">
                      确定从钥匙串永久移除？
                    </span>
                    <div className="constella-ext__confirm-actions">
                      <button
                        type="button"
                        className="constella-ext__btn constella-ext__btn--ghost constella-ext__btn--sm"
                        disabled={deletingKey}
                        onClick={() => setConfirmDelete(false)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="constella-ext__btn constella-ext__btn--danger constella-ext__btn--sm"
                        disabled={deletingKey}
                        onClick={handleDeleteKeyConfirm}
                      >
                        {deletingKey ? "删除中…" : "确认删除"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="constella-ext__btn constella-ext__btn--danger-outline constella-ext__btn--sm"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    从钥匙串删除此密钥
                  </button>
                )}
              </div>
            ) : null}
          </section>
        )}
      </div>
    </aside>
  );
}
