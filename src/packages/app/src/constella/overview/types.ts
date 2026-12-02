// 星汇 Constella · 任务总览 & 成员状态栏 数据契约（v0，Claude 起草，2026-12-02）
// 组件只通过 props 拿数据；数据来源（派活记录、演练记录）由 Codex 的后端决定。
// 要改契约：写进 src/overview/NOTES.md 并说明理由，不要静默改字段含义。

/** 一个任务（星衍在群里下达的一件事），由主管拆成若干步骤。 */
export interface Task {
  id: string;
  groupId: string;
  title: string;              // 一句话，如"做一个登录页"
  createdAt: string;          // ISO
  state: "running" | "done" | "failed" | "paused";
  /** 整个任务的进度，0–100，按"已完成步骤 / 总步骤"算，是估计值（界面写"约 N%"）。 */
  percent: number;
  stages: Stage[];            // 总线视图用
  events: LaneEvent[];        // 泳道视图用
  /** true = 来自"只记账演练"，界面要明确标出"演练" */
  rehearsal?: boolean;
}

/** 总线视图的一个节点：一段阶段性总结，不零碎。 */
export interface Stage {
  id: string;
  /** 上游节点 id；多个 = 汇合；多个 Stage 共用同一 parent = 并行分叉 */
  after: string[];
  actor: string;              // Member.id（主要负责人）
  summary: string;            // 白话总结：做到了什么进度
  state: "done" | "running" | "waiting" | "failed";
  startedAt?: string;
  endedAt?: string;
}

/** 泳道视图的一个小点：一条消息/一次动作浓缩成一句话。 */
export interface LaneEvent {
  id: string;
  actor: string;              // Member.id → 哪条泳道
  at: string;                 // ISO → 横坐标
  oneLine: string;            // 悬停时显示：只写"干了什么"
  costUsd?: number;            // 官方 CLI 回报的估算费用，仅用于显示
  tokens?: number;            // 这一步消耗的 token（拿得到才有）
  kind?: "message" | "work" | "handoff" | "error";
}

/** 每个 Agent 在当前任务里的情况（成员状态栏 + 总览里按人汇总）。 */
export interface AgentProgress {
  memberId: string;
  name: string;
  kind: "claude" | "codex" | "gemini" | "cursor" | "opencode" | "other";
  isSupervisor?: boolean;
  /** idle = 显示"闲"；working = 有圆环；done = 刚完成（触发绿色闭合 + 一点彩带）；error = 橙/红 */
  status: "idle" | "working" | "done" | "partial" | "error";
  taskTitle?: string;         // 当前任务的一句话
  percent?: number;           // 0–100，只在 working/done 时有；按步骤跳格，不实时变
  stepLabel?: string;
  stepNumber?: number;
  error?: string;
  stepsDone?: number;
  stepsTotal?: number;
  tokensUsed?: number;        // 本任务累计
}

export interface OverviewCallbacks {
  onOpenEvent?(eventId: string): void;   // 点小点 → 详情（详情内容以后再定）
  onClose?(): void;
}
