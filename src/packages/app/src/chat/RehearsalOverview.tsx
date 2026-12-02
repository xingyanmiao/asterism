import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState, type ReactNode } from "react";

import { OverviewPanel } from "../constella/overview";
import type { AgentProgress } from "../constella/overview/types";
import { rehearsalTasks, type RehearsalEvent } from "../constella/rehearsal";
import type { Message } from "./types";

interface Overview {
  events: RehearsalEvent[];
  notice: string | null;
}

export function RehearsalOverview({
  group,
  messages,
  agents,
  renderAgentIcon,
}: {
  group: string;
  messages: readonly Message[];
  agents: readonly AgentProgress[];
  renderAgentIcon: (agent: AgentProgress, animate: boolean) => ReactNode;
}) {
  const [detailId, setDetailId] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [result, setResult] = useState<Overview>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const next = await invoke<Overview>("constella_rehearsal", { group });
        if (!stopped) {
          setResult(next);
          setError(undefined);
        }
      } catch (failure) {
        if (!stopped) setError(String(failure));
      } finally {
        if (!stopped) timer = setTimeout(read, 3000);
      }
    }
    void read();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [group]);

  const tasks = rehearsalTasks(group, result?.events ?? [], messages);
  const task = tasks.find((item) => item.id === selected) ?? tasks[0];
  const visibleDetail = task?.events.some((event) => event.id === detailId);
  const detailedRecord =
    result?.events.find((event) => event.messageId === detailId) ??
    result?.events.find((event) => `wake-${event.messageId}` === detailId);
  const detail = visibleDetail
    ? (messages.find((message) => message.id === detailId)?.body ??
      detailedRecord?.detail)
    : undefined;
  const notice = error ?? result?.notice;
  return (
    <div className="constella-chat__overview-content">
      {notice && <p role="alert">{notice}</p>}
      {task && (
        <>
          <select
            aria-label="切换任务"
            value={task.id}
            onChange={(event) => setSelected(event.target.value)}
          >
            {tasks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
          <OverviewPanel
            task={task}
            agents={agents}
            renderAgentIcon={renderAgentIcon}
            callbacks={{
              onOpenEvent: (id) =>
                setDetailId((current) => (current === id ? undefined : id)),
            }}
          />
          {detail && (
            <section
              className="constella-chat__overview-detail"
              aria-label="消息详情"
            >
              <button type="button" onClick={() => setDetailId(undefined)}>
                关闭详情
              </button>
              <p>{detail}</p>
            </section>
          )}
        </>
      )}
      <details
        className="constella-chat__overview-events"
        open={task ? undefined : true}
      >
        <summary>调度记录</summary>
        {result?.events.length ? (
          <ol>
            {[...result.events].reverse().map((event) => (
              <li key={event.messageId} data-decision={event.decision}>
                <time dateTime={event.at}>
                  {new Date(event.at).toLocaleString("zh-CN")}
                </time>
                <p>{event.summary}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p>
            {result
              ? "暂无调度记录。"
              : error
                ? "无法读取调度记录。"
                : "正在读取调度记录…"}
          </p>
        )}
      </details>
    </div>
  );
}
