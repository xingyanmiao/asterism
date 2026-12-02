import type { Member, Message } from "./types";

export function handoffLine(
  message: Message,
  members: readonly Member[],
): string | undefined {
  const isHuman = (id: string) =>
    ["xingyan", "human", "星衍"].includes(id) ||
    members.some((member) => member.id === id && member.isMe);
  if (isHuman(message.from) || message.to.some(isHuman)) return undefined;
  const firstLine = (text: string) => text.trim().replace(/\s+/gu, " ");
  if (message.summary?.trim()) return firstLine(message.summary);
  if (message.from === "claude-code" && message.to.includes("codex")) {
    const title = Array.from(
      firstLine(message.body.split(/\r?\n/u, 1)[0] ?? ""),
    )
      .slice(0, 30)
      .join("");
    return `Claude → Codex：${title}`;
  }
  if (message.from === "codex" && message.to.includes("claude-code")) {
    const steps = /^完成的步骤：([^（\n]+)（共 (\d+) 步）$/mu.exec(
      message.body,
    );
    if (steps) {
      const done = steps[1] === "无" ? 0 : steps[1]?.split("、").length;
      return `Codex 完成了 ${done}/${steps[2]} 步`;
    }
    return "Codex 已交付结果";
  }
  const chars = Array.from(firstLine(message.body));
  if (chars.length === 0) return undefined;
  return chars.length > 30 ? `${chars.slice(0, 30).join("")}…` : chars.join("");
}
