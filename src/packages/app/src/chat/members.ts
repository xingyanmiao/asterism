import type { Member, MemberKind } from "./types";

export function kindColorClass(kind: MemberKind): string {
  return `constella-chat__kind-${kind}`;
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
  return memberById(members, id)?.name ?? id;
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
