// 星汇 Constella · 群聊界面数据契约（v0，Claude 起草）
// 界面组件只通过 props 拿数据、通过回调发出动作；数据从哪来由 Codex 的后端接线决定。
// 需要改契约：在 NOTES.md 里写明理由，不要静默改字段含义。

export type MemberKind = "human" | "claude" | "codex" | "gemini" | "cursor" | "opencode" | "other";

export interface Member {
  id: string;            // 稳定 ID
  name: string;          // 显示名，如 "星衍"、"Codex"
  kind: MemberKind;
  isMe?: boolean;        // 操作者本人（星衍）
}

export interface Group {
  id: string;            // 固定群 ID（文件夹名）
  name: string;          // 显示名，可改
  members: Member[];
  unread: number;
  lastMessageAt?: string; // ISO 时间
  lastPreview?: string;
}

export interface Message {
  id: string;            // 稳定消息 ID
  groupId: string;
  from: string;          // Member.id
  to: string[];          // Member.id 列表；空数组 = 全群
  body: string;          // 原文（不含摘要行）
  summary?: string;      // 解析自末尾独占一行的 ⟦摘要：…⟧；缺失时界面显示“暂无摘要”
  sentAt: string;        // ISO 时间
  replyTo?: string;      // 明确的回复关系才有；流程图只按它画连线
  status?: "sending" | "sent" | "failed";
}

// 流程图节点状态（为第二阶段“自动调度”预留：一次叫醒 = 一个有生命周期的节点）
export type FlowNodeState = "done" | "running" | "waiting" | "needs-approval" | "blocked" | "failed";

export interface FlowNode {
  id: string;            // 通常 = Message.id
  messageId?: string;
  actor: string;         // Member.id
  targets: string[];     // Member.id
  text: string;          // 大白话：谁 → 做了什么 → 结果/在等谁
  state: FlowNodeState;
  at: string;
  parentId?: string;     // 连线来源
  durationMs?: number;
  files?: string[];      // 产出文件相对路径（预留）
}

export interface ChatCallbacks {
  onSelectGroup(groupId: string): void;
  onSend(groupId: string, body: string, to: string[]): void;
  onOpenMessage(messageId: string): void;     // 流程图节点 → 定位原文
  onSearch?(groupId: string, query: string): void;
}
