import type { Member, MemberKind } from "./types";

export function kindColorClass(kind: MemberKind): string {
  return `constella-chat__kind-${kind}`;
}

const DEFAULT_USER_NICKNAME = "星衍";
let currentUserNickname = DEFAULT_USER_NICKNAME;

/** 获取当前用户昵称（用于 xingyan 的显示名）。 */
export function getUserNickname(): string {
  return currentUserNickname;
}

/** 更新当前用户昵称；空字符串回退为默认「星衍」。 */
export function setUserNickname(nickname: string): void {
  const trimmed = nickname.trim();
  currentUserNickname = trimmed.length > 0 ? trimmed : DEFAULT_USER_NICKNAME;
}

const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  "claude-code": "Claude",
  codex: "Codex",
  antigravity: "Neon",
  cursor: "Cursor",
  opencode: "OpenCode",
};

/** 将内部成员 ID 转为面向用户的显示名；未知 ID 原样返回。 */
export function displayNameForId(id: string, fallback?: string): string {
  if (id === "xingyan" || id === "星衍") return currentUserNickname;
  if (Object.hasOwn(DISPLAY_NAMES, id)) return DISPLAY_NAMES[id] ?? id;
  if (fallback === "xingyan" || fallback === "星衍") return currentUserNickname;
  if (fallback && Object.hasOwn(DISPLAY_NAMES, fallback)) {
    return DISPLAY_NAMES[fallback] ?? fallback;
  }
  return fallback || id;
}

export function memberById(
  members: readonly Member[],
  id: string,
): Member | undefined {
  return members.find((m) => m.id === id);
}

export function memberDisplayName(
  members: readonly Member[],
  id: string,
): string {
  return displayNameForId(id, memberById(members, id)?.name);
}

export type BotKind = Exclude<MemberKind, "human">;

const EXACT_BOT_KINDS: Readonly<Record<string, BotKind>> = {
  "claude-code": "claude",
  codex: "codex",
  antigravity: "gemini",
  cursor: "cursor",
  opencode: "opencode",
};

/**
 * 按发送人推断小机器人类型：
 * 1. 先按成员 ID 精确匹配（claude-code / codex / antigravity / cursor / opencode）
 * 2. 若 member.kind 已明确为具体机器人类型则直接采用
 * 3. 再对 ID 与显示名做模糊匹配（兼容旧群如 Claude / DeepSeek / Neon 等）
 * 4. 都匹配不上则返回 "other"（显示首字母）
 */
export function inferBotKind(
  id: string,
  member?: Partial<Pick<Member, "name" | "kind">>,
): BotKind {
  if (Object.hasOwn(EXACT_BOT_KINDS, id)) {
    const exact = EXACT_BOT_KINDS[id];
    if (exact) return exact;
  }
  if (member?.kind && member.kind !== "other" && member.kind !== "human") {
    return member.kind;
  }
  const text = `${id} ${member?.name ?? ""}`.toLowerCase();
  if (text.includes("claude")) return "claude";
  if (text.includes("codex")) return "codex";
  if (
    text.includes("gemini") ||
    text.includes("neon") ||
    text.includes("antigravity")
  ) {
    return "gemini";
  }
  if (text.includes("cursor")) return "cursor";
  if (text.includes("opencode") || text.includes("deepseek")) return "opencode";
  return "other";
}

export function isOwnMember(
  members: readonly Member[],
  id: string,
): boolean {
  const member = memberById(members, id);
  if (member) return Boolean(member.isMe);
  return id === "xingyan" || id === "星衍";
}

export function kindAccentVar(kind: MemberKind): string {
  switch (kind) {
    case "claude":
      return "var(--chat-claude)";
    case "codex":
      return "var(--chat-codex)";
    case "gemini":
      return "var(--chat-gemini)";
    case "cursor":
      return "var(--chat-cursor)";
    case "human":
      return "var(--chat-human)";
    default:
      return "var(--chat-other)";
  }
}
