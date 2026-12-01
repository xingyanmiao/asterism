import type {
  ChatCallbacks,
  FlowNode,
  Group,
  Member,
  Message,
} from "./types";

/** 虚构示例数据 — 勿当作真实聊天记录。 */

export const sampleMembers: Member[] = [
  { id: "xingyan", name: "星衍", kind: "human", isMe: true },
  { id: "claude", name: "Claude", kind: "claude" },
  { id: "codex", name: "Codex", kind: "codex" },
  { id: "neon", name: "Neon", kind: "gemini" },
  { id: "cursor-ide", name: "cursor-ide", kind: "cursor" },
  { id: "deepseek", name: "DeepSeek", kind: "other" },
];

const lab1Members = sampleMembers;

export const sampleGroups: Group[] = [
  {
    id: "lab_1",
    name: "lab_1 · 星汇",
    members: lab1Members,
    unread: 3,
    lastMessageAt: "2026-12-01T16:05:00.000Z",
    lastPreview: "Claude：流程图面板开工…",
  },
  {
    id: "empty_orbit",
    name: "空群 · 尚未发言",
    members: [
      sampleMembers[0]!,
      sampleMembers[1]!,
      { id: "ghost", name: "待加入", kind: "other" },
    ],
    unread: 0,
    lastPreview: "还没有消息",
  },
  {
    id: "dark_room",
    name: "深色预览室",
    members: lab1Members,
    unread: 1,
    lastMessageAt: "2026-12-01T15:40:00.000Z",
    lastPreview: "Neon：深色 token 自检…",
  },
];

export const sampleMessages: Message[] = [
  {
    id: "m1",
    groupId: "lab_1",
    from: "claude",
    to: [],
    body: "开工：群聊三栏 + 实时流程图。数据走 props，动作走 ChatCallbacks。\n⟦摘要：Claude 宣布开工并约定 props 契约⟧",
    summary: "Claude 宣布开工并约定 props 契约",
    sentAt: "2026-12-01T14:50:00.000Z",
    status: "sent",
  },
  {
    id: "m2",
    groupId: "lab_1",
    from: "xingyan",
    to: ["claude", "cursor-ide"],
    body: "批准。Neon 地区受限，群聊界面改派 cursor-ide。照 DESIGN*.md 做。",
    summary: "星衍批准开工，界面改派给 cursor-ide",
    sentAt: "2026-12-01T14:52:00.000Z",
    replyTo: "m1",
    status: "sent",
  },
  {
    id: "m3",
    groupId: "lab_1",
    from: "neon",
    to: [],
    body: "设计稿已落在 ref/DESIGN*.md：星耀靛蓝、三栏、垂直流程图。\n⟦摘要：Neon 交出外观设计稿⟧",
    summary: "Neon 交出外观设计稿",
    sentAt: "2026-12-01T14:55:00.000Z",
    replyTo: "m1",
    status: "sent",
  },
  {
    id: "m4",
    groupId: "lab_1",
    from: "cursor-ide",
    to: ["claude"],
    body: "收到。先搭 ChatLayout / FlowPanel，示例数据全虚构。",
    // 故意缺 summary → 流程图显示「暂无摘要」
    sentAt: "2026-12-01T15:01:00.000Z",
    replyTo: "m2",
    status: "sent",
  },
  {
    id: "m5",
    groupId: "lab_1",
    from: "codex",
    to: ["cursor-ide"],
    body:
      "接线备忘（虚构长文，测气泡折行与滚动）：\n" +
      "1) Inbox 轮询 → 映射 Message[]\n" +
      "2) replyTo 只认显式回复，不要用时间猜边\n" +
      "3) 摘要行 ⟦摘要：…⟧ 解析后写入 summary，原文仍保留在文件\n" +
      "4) 失败重试走 status=failed，UI 标红即可\n" +
      "……（此处省略一百字假装很长很长很长很长很长很长很长很长的日志片段：" +
      " alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu）",
    summary: "Codex 说明后端接线与摘要解析规则",
    sentAt: "2026-12-01T15:10:00.000Z",
    replyTo: "m4",
    status: "sent",
  },
  {
    id: "m6",
    groupId: "lab_1",
    from: "deepseek",
    to: [],
    body: "ACK",
    summary: "DeepSeek 确认收到",
    sentAt: "2026-12-01T15:11:00.000Z",
    replyTo: "m1",
    status: "sent",
  },
  {
    id: "m7",
    groupId: "lab_1",
    from: "xingyan",
    to: ["codex"],
    body: "这条是发送失败的演示（虚构）。",
    summary: "星衍发往 Codex 的消息失败（演示）",
    sentAt: "2026-12-01T15:20:00.000Z",
    replyTo: "m5",
    status: "failed",
  },
  {
    id: "m8",
    groupId: "lab_1",
    from: "claude",
    to: ["cursor-ide"],
    body: "继续：FlowPanel 要给 running / needs-approval / blocked 留样式。\n⟦摘要：Claude 要求预留节点调度状态样式⟧",
    summary: "Claude 要求预留节点调度状态样式",
    sentAt: "2026-12-01T16:05:00.000Z",
    replyTo: "m4",
    status: "sent",
  },
  {
    id: "d1",
    groupId: "dark_room",
    from: "neon",
    to: [],
    body: "深色模式自检：侧栏石墨、我方深靛蓝气泡、未读红点。\n⟦摘要：Neon 做深色主题自检⟧",
    summary: "Neon 做深色主题自检",
    sentAt: "2026-12-01T15:40:00.000Z",
    status: "sent",
  },
];

export const sampleFlowNodes: FlowNode[] = [
  {
    id: "m1",
    messageId: "m1",
    actor: "claude",
    targets: [],
    text: "Claude → 全员：宣布开工并约定 props 契约",
    state: "done",
    at: "2026-12-01T14:50:00.000Z",
  },
  {
    id: "m2",
    messageId: "m2",
    actor: "xingyan",
    targets: ["claude", "cursor-ide"],
    text: "星衍 → Claude/cursor-ide：批准开工，界面改派",
    state: "done",
    at: "2026-12-01T14:52:00.000Z",
    parentId: "m1",
  },
  {
    id: "m3",
    messageId: "m3",
    actor: "neon",
    targets: [],
    text: "Neon → 全员：交出外观设计稿",
    state: "done",
    at: "2026-12-01T14:55:00.000Z",
    parentId: "m1",
  },
  {
    id: "m4",
    messageId: "m4",
    actor: "cursor-ide",
    targets: ["claude"],
    text: "暂无摘要",
    state: "running",
    at: "2026-12-01T15:01:00.000Z",
    parentId: "m2",
  },
  {
    id: "m5",
    messageId: "m5",
    actor: "codex",
    targets: ["cursor-ide"],
    text: "Codex → cursor-ide：说明接线与摘要解析规则",
    state: "waiting",
    at: "2026-12-01T15:10:00.000Z",
    parentId: "m4",
  },
  {
    id: "m6",
    messageId: "m6",
    actor: "deepseek",
    targets: [],
    text: "DeepSeek → 全员：确认收到",
    state: "done",
    at: "2026-12-01T15:11:00.000Z",
    parentId: "m1",
  },
  {
    id: "m7",
    messageId: "m7",
    actor: "xingyan",
    targets: ["codex"],
    text: "星衍 → Codex：消息发送失败（演示）",
    state: "failed",
    at: "2026-12-01T15:20:00.000Z",
    parentId: "m5",
  },
  {
    id: "m8",
    messageId: "m8",
    actor: "claude",
    targets: ["cursor-ide"],
    text: "Claude → cursor-ide：要求预留节点调度状态样式",
    state: "needs-approval",
    at: "2026-12-01T16:05:00.000Z",
    parentId: "m4",
  },
  {
    id: "d1",
    messageId: "d1",
    actor: "neon",
    targets: [],
    text: "Neon → 全员：深色主题自检",
    state: "blocked",
    at: "2026-12-01T15:40:00.000Z",
  },
];

export const sampleCallbacks: ChatCallbacks = {
  onSelectGroup(groupId) {
    console.info("[sample] select group", groupId);
  },
  onSend(groupId, body, to) {
    console.info("[sample] send", { groupId, body, to });
  },
  onOpenMessage(messageId) {
    console.info("[sample] open message", messageId);
  },
  onSearch(groupId, query) {
    console.info("[sample] search", { groupId, query });
  },
};

export function messagesForGroup(groupId: string): Message[] {
  return sampleMessages.filter((m) => m.groupId === groupId);
}

export function flowNodesForGroup(groupId: string): FlowNode[] {
  const ids = new Set(messagesForGroup(groupId).map((m) => m.id));
  return sampleFlowNodes.filter(
    (n) => ids.has(n.id) || (n.messageId != null && ids.has(n.messageId)),
  );
}
