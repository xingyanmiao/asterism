import type { Member, Message } from "../chat/types";
import type { AgentProgress, LaneEvent, Task } from "./overview/types";

export interface RehearsalEvent {
  at: string;
  messageId: string;
  chainId: string;
  target: string | null;
  triggerTitle?: string;
  summary: string;
  decision: "wouldWake" | "blocked" | "noWake";
}

export function idleProgress(
  members: readonly Member[],
  supervisorId: string | null | undefined,
): AgentProgress[] {
  return members.map((member) => ({
    memberId: member.id,
    name: member.name,
    kind: member.kind === "human" ? "other" : member.kind,
    isSupervisor: member.id === supervisorId,
    status: "idle",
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
      task.stages.push({
        id: record.messageId,
        actor: record.target,
        summary: record.summary,
        after: previous ? [previous.id] : [],
        state: blocked ? "failed" : "waiting",
      });
      if (blocked) task.state = "failed";
    }
  }
  return [...tasks.values()].reverse();
}
