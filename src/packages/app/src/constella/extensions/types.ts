// 星汇 Constella · 拓展页数据契约（v1，Gemini 4 Neon 起草）
// 界面组件只通过 props 读取数据、通过回调发出动作；
// 配置文件读写、本机 CLI 探测与 macOS 钥匙串存取全部由宿主（Codex 后端）负责。

/** 本机自动发现的官方 CLI 工具标识（合规红线：只调原版 CLI；登录凭证仅在用户按厂商开启额度读取后于本机查询额度） */
export type LocalToolKind =
  "claude-code" | "codex" | "cursor" | "antigravity" | "opencode";

/** 支持通过 API Key 直接接入的服务商标识（custom 为任意 OpenAI 兼容端点） */
export type ApiProviderId =
  | "deepseek"
  | "qwen"
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
  | "custom";

/** Agent 接入来源：区分本机官方工具与 API Key 接入 */
export type AgentSource =
  | {
      readonly kind: "local";
      /** 本机官方 CLI 类型 */
      readonly tool: LocalToolKind;
      /** 自动探测到的可执行文件路径（仅用于展示排查） */
      readonly binaryPath?: string;
      /** 自动探测到的版本字符串（可选） */
      readonly version?: string;
    }
  | {
      readonly kind: "api-key";
      /** 关联的钥匙串脱敏条目 ID（对应 ApiKeyEntry.id，绝不含明文密钥） */
      readonly keyId: string;
      /** 服务商标识 */
      readonly provider: ApiProviderId;
      /** 服务商显示名，如 "DeepSeek"、"通义千问" */
      readonly providerName: string;
      /** 接入时绑定的默认模型 ID */
      readonly model: string;
      /** 自定义兼容接口地址（仅 custom 或自建代理网关时展示） */
      readonly baseUrl?: string;
    };

/**
 * Agent 运行与鉴权状态：
 * - installed：本机官方 CLI 已安装且可正常调用
 * - not-installed：本机未检测到该官方 CLI
 * - not-logged-in：已检测到官方 CLI，但用户尚未在终端完成登录
 * - key-valid：API Key 校验通过，可正常调用
 * - key-invalid：API Key 失效、余额不足或鉴权失败
 */
export type AgentStatus =
  "installed" | "not-installed" | "not-logged-in" | "key-valid" | "key-invalid";

export type ThinkingEffort =
  "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

/**
 * 思考强度支持能力声明：
 * 不同 CLI 工具与模型对推理深度的支持不一；supported 为 false 时
 * 设置面板会禁用思考强度分段控件并展示 unsupportedReason。
 */
export interface ThinkingCapability {
  readonly supported: boolean;
  /** 支持的档位子集 */
  readonly supportedLevels?: readonly ThinkingEffort[];
  /** 不支持或部分受限时的原因说明 */
  readonly unsupportedReason?: string;
}

/** 模型下拉列表选项 */
export interface ModelOption {
  readonly id: string;
  readonly label: string;
  /** 可选短标签，如 "推荐"、"推理"、"轻量" */
  readonly tag?: string;
  readonly supportedLevels?: readonly string[];
  readonly supportsFast?: boolean;
  readonly isDefault?: boolean;
}

/** 视觉家族色槽（对齐 src/chat/ 成员色板） */
export type AgentAccentKind =
  "claude" | "codex" | "gemini" | "cursor" | "opencode" | "other";

/** 单个 Agent 的全局默认配置与运行态信息 */
export interface AgentProfile {
  /** 稳定唯一 ID，如 "claude-code"、"codex"、"api-deepseek-main" */
  readonly id: string;
  /** 界面展示名，如 "Claude Code"、"DeepSeek 推理主力" */
  readonly name: string;
  /** 接入来源（本机官方工具或 API Key） */
  readonly source: AgentSource;
  /** 当前可用/鉴权状态 */
  readonly status: AgentStatus;
  /** 状态补充提示（例如安装指引、报错摘要） */
  readonly statusMessage?: string;
  /** 全局默认模型 ID */
  readonly model: string;
  /** 该 Agent 可选的模型列表 */
  readonly availableModels: readonly ModelOption[];
  /** 全局默认分工 / 角色说明（供调度与群规则引用，Agent 只读） */
  readonly roleDescription: string;
  /** 全局默认思考强度；工具不支持思考强度时为 null */
  readonly fast?: boolean;
  readonly thinkingEffort: ThinkingEffort | null;
  /** 思考强度能力声明 */
  readonly thinkingCapability: ThinkingCapability;
  /** 视觉识别色槽（可选，未传时按 source 自动推断） */
  readonly accentKind?: AgentAccentKind;
}

/** 群覆盖选择器使用的轻量群引用 */
export interface ExtensionGroupRef {
  /** 固定群 ID（对应 agmsg 群名） */
  readonly id: string;
  /** 群显示名 */
  readonly name: string;
}

/**
 * 可在单群维度覆盖的字段集合。
 * 约定：只存放显式覆盖字段；字段省略或为 undefined 表示「沿用全局默认」。
 */
export interface AgentOverrideFields {
  readonly model?: string;
  readonly roleDescription?: string;
  readonly fast?: boolean;
  readonly thinkingEffort?: ThinkingEffort;
}

/** 某个群对某个 Agent 的局部覆盖记录 */
export interface GroupOverride {
  /** 固定群 ID */
  readonly groupId: string;
  /** 目标 Agent ID（对应 AgentProfile.id） */
  readonly agentId: string;
  /** 仅包含显式覆盖字段 */
  readonly overrides: AgentOverrideFields;
}

/**
 * 默认主管设置：
 * - auto：自动检测——已发现的 Claude Code 优先，否则回退 Codex
 * - manual：手动指定任意一个已接入的 Agent
 */
export type SupervisorConfig =
  | {
      readonly mode: "auto";
      /** 宿主按 auto 规则解析出的实际主管 Agent ID（可选，未传时由界面按同样规则推断） */
      readonly resolvedAgentId?: string | null;
    }
  | {
      readonly mode: "manual";
      /** 手动指定的 Agent ID */
      readonly agentId: string;
    };

/**
 * 界面可读取的 API Key 脱敏记录。
 * 安全红线：组件状态与持久化配置永远拿不到明文密钥；
 * 明文密钥仅在新增提交瞬间通过 onAddApiKey 回调交给宿主写入 macOS 钥匙串。
 */
export interface ApiKeyEntry {
  /** 钥匙串条目的稳定 ID */
  readonly id: string;
  /** 服务商标识 */
  readonly provider: ApiProviderId;
  /** 服务商显示名，如 "DeepSeek"、"通义千问" */
  readonly providerName: string;
  /** 用户自定义的密钥显示名 */
  readonly label: string;
  /** 密钥末四位（仅用于界面核对，如 "7f2c"） */
  readonly lastFour: string;
  /** 创建时间（ISO 8601） */
  readonly createdAt: string;
  /** 可选：创建时绑定的默认模型 ID */
  readonly defaultModel?: string;
  /** 可选：自定义兼容端点 */
  readonly baseUrl?: string;
}

/**
 * 新增 API Key 提交载荷。
 * 仅在提交瞬间传递给宿主写入 macOS 钥匙串；弹窗触发回调后会立刻清空输入框内存值。
 */
export interface AddApiKeyPayload {
  readonly provider: ApiProviderId;
  readonly providerName: string;
  /** 用户填写的显示名 */
  readonly label: string;
  /** 明文密钥（一次性传递，宿主存入钥匙串后立即丢弃，不写明文文件、不记日志） */
  readonly apiKey: string;
  /** 初始绑定的模型 ID */
  readonly model: string;
  /** 可选自定义兼容接口地址 */
  readonly baseUrl?: string;
}

/** 服务商预设元数据（供新增 API Key 弹窗渲染与填充默认模型） */
export interface ApiProviderPreset {
  readonly id: ApiProviderId;
  readonly name: string;
  readonly defaultModel: string;
  readonly models: readonly ModelOption[];
  readonly keyPlaceholder: string;
  readonly supportsCustomBaseUrl?: boolean;
  readonly note?: string;
}

/** 更新某个 Agent 全局默认设置的局部补丁 */
export interface AgentGlobalPatch {
  readonly model?: string;
  readonly roleDescription?: string;
  readonly fast?: boolean;
  readonly thinkingEffort?: ThinkingEffort | null;
}

/** 拓展页发出的全部回调动作 */
export interface ExtensionsCallbacks {
  /** 切换默认主管配置（自动 / 手动指定） */
  onChangeSupervisor(next: SupervisorConfig): void;
  /** 修改某个 Agent 的全局默认设置 */
  onUpdateAgentGlobal(agentId: string, patch: AgentGlobalPatch): void;
  /** 更新某个群对某个 Agent 的局部覆盖（只传显式覆盖字段；空对象即清空覆盖） */
  onUpdateGroupOverride(
    groupId: string,
    agentId: string,
    overrides: AgentOverrideFields,
  ): void;
  /** 一键重置某个群对某个 Agent 的全部覆盖，恢复沿用全局默认 */
  onResetGroupOverride(groupId: string, agentId: string): void;
  /** 提交新 API Key 给宿主写入 macOS 钥匙串 */
  onAddApiKey(payload: AddApiKeyPayload): void | Promise<void>;
  /** 从 macOS 钥匙串删除 API Key，并解绑关联 Agent */
  onDeleteApiKey(keyId: string): void | Promise<void>;
  /** 可选：重新探测本机 CLI 与刷新密钥校验状态 */
  onRefreshDiscovery?(): void | Promise<void>;
}
