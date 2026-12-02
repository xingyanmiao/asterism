import { handoffLine } from "../chat/handoff.ts";
import { displayNameForId } from "../chat/members.ts";
import type { Member, Message } from "../chat/types";
import type { AgentProgress, LaneEvent, Task } from "./overview/types";

export interface RehearsalEvent {
  at: string;
  messageId: string;
  chainId: string;
  target: string | null;
  triggerTitle?: string;
  triggerMessageId?: string;
  summary: string;
  decision: "wouldWake" | "woke" | "blocked" | "noWake";
  outcome?: "running" | "done" | "error";
  tokens?: number;
  costUsd?: number;
  replyId?: string;
  parentId?: string;
  line?: string;
  detail?: string;
  task?: { title: string; steps: string[]; stepsDone: number };
}

export interface DispatchActivity {
  group: string;
  agent: string;
  taskTitle: string;
  status: "working" | "done" | "partial" | "error";
  step: string;
  stepsDone: number;
  stepsTotal: number;
  percent: number;
  error: string | null;
}

export function memberProgress(
  members: readonly Member[],
  supervisorId: string | null | undefined,
  activities: readonly DispatchActivity[] = [],
): AgentProgress[] {
  return members.map((member) => {
    const activity = activities.find((entry) => entry.agent === member.id);
    return {
      memberId: member.id,
      name: displayNameForId(member.id, member.name),
      kind: member.kind === "human" ? "other" : member.kind,
      isSupervisor: member.id === supervisorId,
      status: activity?.status ?? "idle",
      ...(activity && {
        taskTitle: activity.taskTitle,
        stepLabel: activity.step,
        stepNumber: Math.min(
          activity.stepsTotal,
          activity.stepsDone +
            Number(activity.status === "working" && activity.step !== "读消息"),
        ),
        stepsDone: activity.stepsDone,
        stepsTotal: activity.stepsTotal,
        percent: activity.percent,
        error: activity.error ?? undefined,
      }),
    };
  });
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
      handoffLine(message, []) ||
      message.summary ||
      Array.from(message.body.trim().replace(/\s+/gu, " "))
        .slice(0, 40)
        .join(""),
    kind: "message",
  }));
  const tasks = new Map<string, Task>();
  const liveChains = new Set(
    records
      .filter(
        (record) => record.decision === "woke" || record.outcome !== undefined,
      )
      .map((record) => record.chainId),
  );
  const delegatedChains = new Set(
    records
      .filter((record) => record.parentId && record.target)
      .map((record) => record.chainId),
  );
  const messageChains = new Map<string, string>();
  for (const record of records) {
    messageChains.set(record.messageId, record.chainId);
    if (record.replyId) messageChains.set(record.replyId, record.chainId);
  }
  const progress = new Map<string, { done: number; total: number }>();
  for (const record of records) {
    let task = tasks.get(record.chainId);
    if (!task) {
      const triggerId = record.triggerMessageId ?? record.chainId;
      const trigger = byId.get(triggerId);
      task = {
        id: record.chainId,
        groupId,
        title:
          (trigger && handoffLine(trigger, [])) ||
          trigger?.summary ||
          trigger?.body.trim().split(/[\r\n。！？!?]/u, 1)[0] ||
          record.triggerTitle ||
          record.summary,
        createdAt: trigger?.sentAt ?? record.at,
        rehearsal: true,
        percent: 0,
        state: "running",
        stages: [],
        events: liveChains.has(record.chainId)
          ? events.filter(
              (event) =>
                event.id === triggerId ||
                messageChains.get(event.id) === record.chainId,
            )
          : events,
      };
      if (delegatedChains.has(record.chainId)) {
        task.stages.push({
          id: `trigger-${record.chainId}`,
          actor: trigger?.from ?? "xingyan",
          after: [],
          summary: task.title,
          state: "done",
        });
      }
      tasks.set(record.chainId, task);
    }
    if (record.target !== null && record.decision !== "noWake") {
      const previous = task.stages.at(-1);
      const blocked = record.decision === "blocked";
      const live = record.decision === "woke" || record.outcome !== undefined;
      const subtotal = record.task;
      if (subtotal) {
        const steps = progress.get(record.chainId) ?? { done: 0, total: 0 };
        steps.done += subtotal.stepsDone;
        steps.total += subtotal.steps.length;
        progress.set(record.chainId, steps);
      }
      const stageState =
        blocked || record.outcome === "error"
          ? "failed"
          : record.outcome === "done"
            ? subtotal && subtotal.stepsDone < subtotal.steps.length
              ? "failed"
              : "done"
            : live
              ? "running"
              : "waiting";
      task.stages.push({
        id: record.messageId,
        actor: record.target,
        summary:
          subtotal && !blocked && record.outcome !== "error"
            ? record.outcome === "done"
              ? record.summary
              : (record.line ?? subtotal.title)
            : record.summary,
        after: record.parentId
          ? [record.parentId]
          : previous
            ? [previous.id]
            : [],
        state: stageState,
      });
      if (live) {
        task.rehearsal = false;
        task.percent = stageState === "done" ? 100 : 50;
        task.state = stageState === "waiting" ? "running" : stageState;
        const reply = record.replyId ? byId.get(record.replyId) : undefined;
        const id = record.replyId ?? `wake-${record.messageId}`;
        task.events = [
          ...task.events.filter((event) => event.id !== id),
          {
            id,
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
  for (const [id, task] of tasks) {
    const steps = progress.get(id);
    if (steps?.total)
      task.percent = Math.round((100 * steps.done) / steps.total);
    if (delegatedChains.has(id)) {
      const states = task.stages.map((stage) => stage.state);
      task.state =
        states.includes("running") || states.includes("waiting")
          ? "running"
          : states.includes("failed")
            ? "failed"
            : "done";
    }
  }
  return [...tasks.values()].reverse();
}
