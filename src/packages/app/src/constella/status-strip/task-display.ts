import type { AgentProgress } from "../overview/types";

const icons = {
  working: { path: "M8 2.5a5.5 5.5 0 1 1-5.5 5.5", label: "思考中" },
  done: { path: "m3.5 8 3 3 6-6", label: "已完成" },
  error: { path: "M8 3.5v5M8 12h.01", label: "出错" },
};

export function taskIcon(status: AgentProgress["status"]) {
  return status === "idle" || status === "partial" ? undefined : icons[status];
}

export function memberTaskDisplay(member: AgentProgress) {
  return {
    title: member.status === "idle" ? "无" : (member.taskTitle ?? "无"),
    startedAt: member.status === "working" ? member.startedAt : undefined,
  };
}
