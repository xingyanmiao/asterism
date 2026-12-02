import type { AgentProgress } from "./types";

export type AgentKind = AgentProgress["kind"];

/** 与 src/chat/chat.css、src/extensions/extensions.css 保持一致的家族色变量 */
export function agentAccentVar(kind: AgentKind): string {
  switch (kind) {
    case "claude":
      return "var(--ov-claude)";
    case "codex":
      return "var(--ov-codex)";
    case "gemini":
      return "var(--ov-gemini)";
    case "cursor":
      return "var(--ov-cursor)";
    case "opencode":
      return "var(--ov-opencode)";
    default:
      return "var(--ov-other)";
  }
}

export function agentInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  // 中文取首字，英文取首字母或前两位
  if (/[\u4e00-\u9fff]/u.test(trimmed[0] ?? "")) {
    return trimmed[0] ?? "?";
  }
  const parts = trimmed.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function formatTokens(tokens: number | undefined): string {
  if (tokens === undefined || !Number.isFinite(tokens) || tokens <= 0) {
    return "—";
  }
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  }
  if (tokens >= 10_000) {
    return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return tokens.toLocaleString("en-US");
}

export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function clampPercent(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}
