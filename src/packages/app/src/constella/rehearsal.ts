import type { Member, Message } from "../chat/types";
import type { AgentProgress, LaneEvent, Task } from "./overview/types";

export interface RehearsalEvent {
  at: string;
  messageId: string;
  chainId: string;
  target: string | null;
  triggerTitle?: string;
  summary: string;
  decision: "wouldWake" | "woke" | "blocked" | "noWake";
  outcome?: "running" | "done" | "error";
  tokens?: number;
  costUsd?: number;
  replyId?: string;
}

export interface ClaudeActivity {
  group: string;
  taskTitle: string;
  status: "working" | "done" | "error";
  step: "读消息" | "回复";
  stepsDone: number;
  percent: number;
  error: string | null;
}

export function memberProgress(
  members: readonly Member[],
  supervisorId: string | null | undefined,
  claude?: ClaudeActivity,
): AgentProgress[] {
  return members.map((member) => ({
    memberId: member.id,
    name: member.name,
    kind: member.kind === "human" ? "other" : member.kind,
    isSupervisor: member.id === supervisorId,
    status: "idle",
    ...(claude &&
      member.id === "claude-code" && {
        status: claude.status,
        taskTitle: claude.taskTitle,
        stepLabel: claude.step,
        stepNumber: claude.step === "读消息" ? 1 : 2,
        stepsDone: claude.stepsDone,
        stepsTotal: 2,
        percent: claude.percent,
        error: claude.error ?? undefined,
      }),
  }));
}

export function rehearsalTasks(
  groupId: string,
  records: readonly RehearsalEvent[],
  messages: readonly Message[],
): Task[] {
  const groupMessages = messages.filter(
    (message) => message.groupId === groupId,
  );
  const byId = new Map(groupMessages.map((message) => [message.id, message]));
  const events: LaneEvent[] = groupMessages.map((message) => ({
    id: message.id,
    actor: message.from,
    at: message.sentAt,
    oneLine:
      message.summary ||
      Array.from(message.body.trim().replace(/\s+/gu, " "))
        .slice(0, 40)
        .join(""),
    kind: "message",
  }));
  const tasks = new Map<string, Task>();
  for (const record of records) {
    let task = tasks.get(record.chainId);
    if (!task) {
      const trigger = byId.get(record.chainId);
      task = {
        id: record.chainId,
        groupId,
        title:
          trigger?.summary ||
          trigger?.body.trim().split(/[\r\n。！？!?]/u, 1)[0] ||
          record.triggerTitle ||
          record.summary,
        createdAt: trigger?.sentAt ?? record.at,
        rehearsal: true,
        percent: 0,
        state: "running",
        stages: [],
        events,
      };
      tasks.set(record.chainId, task);
    }
    if (record.target !== null && record.decision !== "noWake") {
      const previous = task.stages.at(-1);
      const blocked = record.decision === "blocked";
      const live = record.decision === "woke";
      const stageState =
        blocked || record.outcome === "error"
          ? "failed"
          : record.outcome === "done"
            ? "done"
            : live
              ? "running"
              : "waiting";
      task.stages.push({
        id: record.messageId,
        actor: record.target,
        summary: record.summary,
        after: previous ? [previous.id] : [],
        state: stageState,
      });
      if (live) {
        task.rehearsal = false;
        task.percent = stageState === "done" ? 100 : 50;
        task.state = stageState === "waiting" ? "running" : stageState;
        const reply = record.replyId ? byId.get(record.replyId) : undefined;
        task.events = [
          ...task.events.filter((event) => event.id !== reply?.id),
          {
            id: reply?.id ?? `wake-${record.messageId}`,
            actor: record.target,
            at: reply?.sentAt ?? record.at,
            oneLine: record.summary,
            kind: stageState === "failed" ? "error" : "work",
            tokens: record.tokens,
            costUsd: record.costUsd,
          },
        ];
      } else if (blocked) task.state = "failed";
    }
  }
  return [...tasks.values()].reverse();
}
