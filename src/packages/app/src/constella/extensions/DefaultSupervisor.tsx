import { AlertCircle, Crown } from "lucide-react";
import { displayNameForId } from "../../chat/members";
import {
  AGENT_STATUS_META,
  accentCssVar,
  inferAccentKind,
  isAgentReady,
  resolveAutoSupervisor,
} from "./helpers";
import type {
  AgentProfile,
  ExtensionsCallbacks,
  SupervisorConfig,
} from "./types";

export function DefaultSupervisor({
  agents,
  supervisor,
  activeSupervisor,
  onChange,
}: {
  agents: readonly AgentProfile[];
  supervisor: SupervisorConfig;
  activeSupervisor: AgentProfile | null | undefined;
  onChange: ExtensionsCallbacks["onChangeSupervisor"];
}) {
  const readyAgents = agents.filter(isAgentReady);

  const autoResolved = resolveAutoSupervisor(agents);

  const handleSupervisorMode = (mode: "auto" | "manual") => {
    if (mode === "auto") {
      onChange({
        mode: "auto",
        resolvedAgentId: autoResolved?.id ?? null,
      });
      return;
    }
    const fallbackId =
      readyAgents.find((agent) => agent.id === activeSupervisor?.id)?.id ??
      readyAgents[0]?.id;
    if (!fallbackId) return;
    onChange({
      mode: "manual",
      agentId: fallbackId,
    });
  };

  const handleManualSupervisorChange = (agentId: string) => {
    onChange({
      mode: "manual",
      agentId,
    });
  };

  return (
    <section
      className="constella-ext__supervisor-card"
      aria-label="默认主管设置"
      data-slot="supervisor-card"
    >
      <div className="constella-ext__supervisor-left">
        <div className="constella-ext__supervisor-icon" aria-hidden="true">
          <Crown size={18} />
        </div>
        <div className="constella-ext__supervisor-copy">
          <div className="constella-ext__supervisor-title-row">
            <h2 className="constella-ext__supervisor-title">默认主管</h2>
            {activeSupervisor ? (
              <span className="constella-ext__supervisor-live">
                <span
                  className="constella-ext__supervisor-dot"
                  style={{
                    background: accentCssVar(inferAccentKind(activeSupervisor)),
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
            data-active={supervisor.mode === "manual" ? "true" : "false"}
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
              onChange={(e) => handleManualSupervisorChange(e.target.value)}
            >
              {!readyAgents.some((a) => a.id === supervisor.agentId) && (
                <option value={supervisor.agentId} disabled>
                  {displayNameForId(supervisor.agentId, activeSupervisor?.name)}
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
  );
}
