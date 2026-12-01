/** Display helpers shared by chat components. */

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Strip redundant leading "Actor → Targets：" or "Actor：" prefix from flow text
 * because the flow card header already renders "Actor → Targets".
 */
export function stripFlowActorPrefix(
  text: string,
  actorName: string,
  actorId: string,
): string {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const names = [actorName.trim(), actorId.trim()]
    .filter((v, i, arr) => v.length > 0 && arr.indexOf(v) === i)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);

  if (names.length > 0) {
    const actorGroup = `(?:${names.join("|")})`;
    // Match "Claude → 全员：", "星衍 → Claude/cursor-ide：", "Codex -> cursor-ide:"
    const arrowRe = new RegExp(
      `^${actorGroup}\\s*(?:→|->|=>|⟶)\\s*[^：:\\n]{1,64}[：:]\\s*`,
      "iu",
    );
    const strippedArrow = trimmed.replace(arrowRe, "");
    if (strippedArrow !== trimmed && strippedArrow.length > 0) {
      return strippedArrow;
    }

    // Match "Claude：做了什么"
    const colonRe = new RegExp(`^${actorGroup}\\s*[：:]\\s*`, "iu");
    const strippedColon = trimmed.replace(colonRe, "");
    if (strippedColon !== trimmed && strippedColon.length > 0) {
      return strippedColon;
    }
  }

  return trimmed;
}

/** Deterministic subtle gradient index (0..3) for group avatars. */
export function groupAvatarTone(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 4;
}

export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const startOf = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays === 0) return "今天";
  if (diffDays === 1) return "昨天";
  return d.toLocaleDateString("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

export function sameDay(a: string, b: string): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function formatListTime(iso?: string, now = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const startOf = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays === 0) return formatClock(iso);
  if (diffDays === 1) return "昨天";
  if (diffDays < 7) {
    return d.toLocaleDateString("zh-CN", { weekday: "short" });
  }
  return d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

export function groupInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const ascii = trimmed.match(/[A-Za-z0-9]+/g);
  if (ascii && ascii.length > 0) {
    return ascii
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("");
  }
  return trimmed.slice(0, 2);
}

/** Escape text then wrap case-insensitive query hits in <mark>. */
export function highlightText(
  text: string,
  query: string,
): Array<{ type: "text" | "mark"; value: string }> {
  const q = query.trim();
  if (!q) return [{ type: "text", value: text }];
  const parts: Array<{ type: "text" | "mark"; value: string }> = [];
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  let i = 0;
  while (i < text.length) {
    const at = lower.indexOf(needle, i);
    if (at < 0) {
      parts.push({ type: "text", value: text.slice(i) });
      break;
    }
    if (at > i) parts.push({ type: "text", value: text.slice(i, at) });
    parts.push({ type: "mark", value: text.slice(at, at + needle.length) });
    i = at + needle.length;
  }
  return parts;
}
