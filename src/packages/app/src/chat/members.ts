import type { Member, MemberKind } from "./types";

export function kindColorClass(kind: MemberKind): string {
  return `constella-chat__kind-${kind}`;
}

const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  "claude-code": "Claude",
  codex: "Codex",
  antigravity: "Neon",
  cursor: "Cursor",
  opencode: "OpenCode",
  xingyan: "星衍",
};

/** 将内部成员 ID 转为面向用户的显示名；未知 ID 原样返回。 */
export function displayNameForId(id: string, fallback?: string): string {
  if (Object.hasOwn(DISPLAY_NAMES, id)) return DISPLAY_NAMES[id] ?? id;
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

export function isOwnMember(
  members: readonly Member[],
  id: string,
): boolean {
  return Boolean(memberById(members, id)?.isMe);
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
