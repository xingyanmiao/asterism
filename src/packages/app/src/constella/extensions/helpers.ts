import { formatEffortLabel } from "./model-query.ts";
import type {
  AgentAccentKind,
  AgentOverrideFields,
  AgentProfile,
  AgentStatus,
  ApiProviderPreset,
  GroupOverride,
  ModelOption,
  SupervisorConfig,
  ThinkingEffort,
} from "./types";

export interface ThinkingLevelMeta {
  readonly value: ThinkingEffort;
  readonly hint: string;
}

export const THINKING_LEVELS: readonly ThinkingLevelMeta[] = [
  { value: "low", hint: "快速响应，轻量思考" },
  { value: "medium", hint: "速度与深度均衡" },
  { value: "high", hint: "复杂推理与架构任务" },
  { value: "xhigh", hint: "深入推理" },
  { value: "max", hint: "深度推演，耗时与额度更高" },
  { value: "ultra", hint: "处理特别复杂的任务" },
];

export const STANDARD_THINKING_LEVELS = THINKING_LEVELS.filter(
  ({ value }) => value !== "ultra",
).map(({ value }) => value);

export function modelThinkingSettings(
  agent: Pick<
    AgentProfile,
    "thinkingCapability" | "source" | "availableModels"
  >,
  modelId: string,
  models: readonly ModelOption[] = agent.availableModels,
) {
  const isCodex =
    agent.source.kind === "local" && agent.source.tool === "codex";
  const id = modelId.trim();
  const model = isCodex
    ? models.find((option) => (id ? option.id === id : option.isDefault))
    : undefined;
  const supportedLevels =
    model?.supportedLevels === undefined
      ? (agent.thinkingCapability.supportedLevels ?? STANDARD_THINKING_LEVELS)
      : THINKING_LEVELS.map(({ value }) => value).filter((level) =>
          model.supportedLevels?.includes(level),
        );
  return {
    thinkingCapability: {
      ...agent.thinkingCapability,
      supportedLevels,
      supported:
        agent.thinkingCapability.supported && supportedLevels.length > 0,
    },
    supportsFast: isCodex && model?.supportsFast !== false,
  };
}

export function resolveThinkingEffort(
  effort: ThinkingEffort | null,
  capability: AgentProfile["thinkingCapability"],
): ThinkingEffort | null {
  if (!capability.supported || effort === null) return null;
  const levels = capability.supportedLevels ?? STANDARD_THINKING_LEVELS;
  const index = THINKING_LEVELS.findIndex(({ value }) => value === effort);
  return (
    THINKING_LEVELS.slice(0, index + 1).findLast(({ value }) =>
      levels.includes(value),
    )?.value ?? null
  );
}

export interface StatusMeta {
  readonly label: string;
  readonly tone: "ok" | "warn" | "danger" | "muted";
  readonly ready: boolean;
}

export const AGENT_STATUS_META: Record<AgentStatus, StatusMeta> = {
  installed: { label: "已安装", tone: "ok", ready: true },
  "not-installed": { label: "未安装", tone: "muted", ready: false },
  "not-logged-in": { label: "未登录", tone: "warn", ready: false },
  "key-valid": { label: "密钥有效", tone: "ok", ready: true },
  "key-invalid": { label: "密钥无效", tone: "danger", ready: false },
};

export const API_PROVIDER_PRESETS: readonly ApiProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    defaultModel: "deepseek-reasoner",
    models: [
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner (R1)", tag: "推理" },
      { id: "deepseek-chat", label: "DeepSeek Chat (V3)", tag: "通用" },
    ],
    keyPlaceholder: "sk-••••••••••••••••••••••••",
    note: "使用 DeepSeek 官方开放平台按量计费接口",
  },
  {
    id: "qwen",
    name: "通义千问",
    defaultModel: "qwen-max",
    models: [
      { id: "qwen-max", label: "Qwen Max", tag: "推荐" },
      { id: "qwq-plus", label: "QwQ Plus", tag: "推理" },
      { id: "qwen-plus", label: "Qwen Plus", tag: "均衡" },
    ],
    keyPlaceholder: "sk-••••••••••••••••••••••••",
    note: "阿里云百炼 DashScope 兼容接口",
  },
  {
    id: "openai",
    name: "OpenAI",
    defaultModel: "gpt-5.2",
    models: [
      { id: "gpt-5.2", label: "GPT-5.2", tag: "推荐" },
      { id: "o3", label: "o3", tag: "推理" },
      { id: "gpt-4.1-mini", label: "GPT-4.1 mini", tag: "轻量" },
    ],
    keyPlaceholder: "sk-proj-••••••••••••••••••",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    defaultModel: "claude-sonnet-4-6",
    models: [
      { id: "claude-opus-4-6", label: "Claude Opus 4.6", tag: "旗舰" },
      { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6", tag: "推荐" },
      { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", tag: "轻量" },
    ],
    keyPlaceholder: "sk-ant-••••••••••••••••••",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    defaultModel: "gemini-3.5-pro",
    models: [
      { id: "gemini-3.5-pro", label: "Gemini 3.5 Pro", tag: "推荐" },
      { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", tag: "快速" },
    ],
    keyPlaceholder: "AIza••••••••••••••••••••••",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    defaultModel: "anthropic/claude-sonnet-4.6",
    models: [
      {
        id: "anthropic/claude-sonnet-4.6",
        label: "anthropic/claude-sonnet-4.6",
        tag: "聚合",
      },
      {
        id: "deepseek/deepseek-r1",
        label: "deepseek/deepseek-r1",
        tag: "推理",
      },
      { id: "qwen/qwen-max", label: "qwen/qwen-max" },
    ],
    keyPlaceholder: "sk-or-v1-••••••••••••••••",
  },
  {
    id: "custom",
    name: "自定义（OpenAI 兼容）",
    defaultModel: "",
    models: [],
    keyPlaceholder: "填写服务商提供的 API Key",
    supportsCustomBaseUrl: true,
    note: "支持任意 OpenAI Chat Completions 兼容端点",
  },
];

export function isAgentReady(agent: AgentProfile): boolean {
  return AGENT_STATUS_META[agent.status].ready;
}

export function inferAccentKind(agent: AgentProfile): AgentAccentKind {
  if (agent.accentKind) return agent.accentKind;
  if (agent.source.kind === "local") {
    switch (agent.source.tool) {
      case "claude-code":
        return "claude";
      case "codex":
        return "codex";
      case "antigravity":
        return "gemini";
      case "cursor":
        return "cursor";
      case "opencode":
        return "opencode";
    }
  }
  switch (agent.source.provider) {
    case "anthropic":
      return "claude";
    case "openai":
      return "codex";
    case "gemini":
      return "gemini";
    default:
      return "other";
  }
}

export function accentCssVar(kind: AgentAccentKind): string {
  switch (kind) {
    case "claude":
      return "var(--ext-claude)";
    case "codex":
      return "var(--ext-codex)";
    case "gemini":
      return "var(--ext-gemini)";
    case "cursor":
      return "var(--ext-cursor)";
    case "opencode":
      return "var(--ext-opencode)";
    default:
      return "var(--ext-other)";
  }
}

export function agentInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const words = trimmed.match(/[A-Za-z0-9]+/g);
  if (words && words.length > 0) {
    if (words.length >= 2) {
      const a = words[0]?.[0] ?? "";
      const b = words[1]?.[0] ?? "";
      return (a + b).toUpperCase();
    }
    return (words[0] ?? "").slice(0, 2).toUpperCase();
  }
  return trimmed.slice(0, 2);
}

/**
 * 按规则解析「自动主管」：
 * 优先选择已安装可用的 Claude Code；未安装/未就绪则回退已安装可用的 Codex；
 * 若两者皆不可用，返回 null。
 */
export function resolveAutoSupervisor(
  agents: readonly AgentProfile[],
): AgentProfile | null {
  const claudeReady = agents.find(
    (a) =>
      a.source.kind === "local" &&
      a.source.tool === "claude-code" &&
      a.status === "installed",
  );
  if (claudeReady) return claudeReady;

  const codexReady = agents.find(
    (a) =>
      a.source.kind === "local" &&
      a.source.tool === "codex" &&
      a.status === "installed",
  );
  if (codexReady) return codexReady;

  return null;
}

/** 解析当前实际生效的主管 Agent */
export function resolveActiveSupervisor(
  config: SupervisorConfig,
  agents: readonly AgentProfile[],
): AgentProfile | null {
  if (config.mode === "manual") {
    return agents.find((a) => a.id === config.agentId) ?? null;
  }
  if (config.resolvedAgentId) {
    const explicit = agents.find((a) => a.id === config.resolvedAgentId);
    if (explicit) return explicit;
  }
  return resolveAutoSupervisor(agents);
}

export function findGroupOverride(
  groupOverrides: readonly GroupOverride[],
  groupId: string,
  agentId: string,
): AgentOverrideFields | undefined {
  return groupOverrides.find(
    (item) => item.groupId === groupId && item.agentId === agentId,
  )?.overrides;
}

export function countOverriddenFields(
  overrides: AgentOverrideFields | undefined,
): number {
  if (!overrides) return 0;
  let count = 0;
  if (overrides.model !== undefined) count += 1;
  if (overrides.roleDescription !== undefined) count += 1;
  if (overrides.thinkingEffort !== undefined) count += 1;
  if (overrides.fast !== undefined) count += 1;
  return count;
}

export function countGroupsOverridingAgent(
  groupOverrides: readonly GroupOverride[],
  agentId: string,
): number {
  let count = 0;
  for (const item of groupOverrides) {
    if (item.agentId === agentId && countOverriddenFields(item.overrides) > 0) {
      count += 1;
    }
  }
  return count;
}

export const thinkingLabel = formatEffortLabel;

export function formatModelLabel(agent: AgentProfile, modelId: string): string {
  const opt = agent.availableModels.find((m) => m.id === modelId);
  return opt ? opt.label : modelId || "未选择模型";
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}
