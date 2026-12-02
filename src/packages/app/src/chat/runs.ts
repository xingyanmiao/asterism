import { sameDay } from "./format.ts";
import type { Message } from "./types";

/** 连续消息允许合并为同一段的最大时间间隔（5 分钟）。 */
export const RUN_GAP_MS = 5 * 60_000;

export type RunPosition = "single" | "start" | "middle" | "end";

export type RunMessage = Pick<Message, "from" | "to" | "sentAt">;

export interface MessageRun<T extends RunMessage = Message> {
  message: T;
  isFirstInRun: boolean;
  isLastInRun: boolean;
  showDay: boolean;
  position: RunPosition;
}

export interface GroupRunsOptions<T extends RunMessage = Message> {
  /** 允许归入同一段的最大相邻间隔（毫秒），超过则另起一段；默认 5 分钟。 */
  maxGapMs?: number;
  /** 判定是否为 Agent 交接轻气泡；轻气泡与普通气泡互不合并，连续轻气泡按发送人归段。 */
  isHandoff?: (message: T) => boolean;
}

function recipientKey(to: readonly string[]): string {
  if (to.length === 0) return "";
  if (to.length === 1) return to[0] ?? "";
  return [...new Set(to)].sort().join("\0");
}

function continuesRun<T extends RunMessage>(
  prev: T,
  curr: T,
  maxGapMs: number,
  isHandoff?: (message: T) => boolean,
): boolean {
  if (prev.from !== curr.from) return false;
  if (!sameDay(prev.sentAt, curr.sentAt)) return false;
  const prevMs = new Date(prev.sentAt).getTime();
  const currMs = new Date(curr.sentAt).getTime();
  if (Number.isNaN(prevMs) || Number.isNaN(currMs)) return false;
  if (Math.abs(currMs - prevMs) > maxGapMs) return false;
  const prevHandoff = Boolean(isHandoff?.(prev));
  const currHandoff = Boolean(isHandoff?.(curr));
  if (prevHandoff !== currHandoff) return false;
  if (!currHandoff && recipientKey(prev.to) !== recipientKey(curr.to)) {
    return false;
  }
  return true;
}

/**
 * 将按时间顺序排列的消息切分为连续说话段落：
 * - 换人、跨日期分隔线、相邻间隔超过 5 分钟，或普通气泡收件人变化时开启新段；
 * - 轻气泡与普通气泡之间总是切段；连续轻气泡按同一发送人归段。
 */
export function groupRuns<T extends RunMessage>(
  messages: readonly T[],
  options: GroupRunsOptions<T> = {},
): MessageRun<T>[] {
  const maxGapMs = options.maxGapMs ?? RUN_GAP_MS;
  const isHandoff = options.isHandoff;
  const runs: MessageRun<T>[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i]!;
    const prev = i > 0 ? messages[i - 1] : undefined;
    const showDay = !prev || !sameDay(prev.sentAt, message.sentAt);
    const isFirstInRun =
      !prev || showDay || !continuesRun(prev, message, maxGapMs, isHandoff);

    runs.push({
      message,
      isFirstInRun,
      isLastInRun: true,
      showDay,
      position: "single",
    });

    if (!isFirstInRun && i > 0) {
      const prevRun = runs[i - 1]!;
      prevRun.isLastInRun = false;
      prevRun.position = prevRun.isFirstInRun ? "start" : "middle";
      runs[i]!.position = "end";
    }
  }

  return runs;
}
