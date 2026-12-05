import * as React from "react";
import { BusView } from "./BusView";
import { LaneView } from "./LaneView";
import { ElapsedTime } from "../status-strip/ElapsedTime";
import { ThinkingIcon } from "../status-strip/ThinkingIcon";
import type { AgentProgress, OverviewCallbacks, Task } from "./types";
import "./overview.css";

export type OverviewViewMode = "bus" | "lane";

export interface OverviewPanelProps {
  task: Task;
  agents: readonly AgentProgress[];
  callbacks?: OverviewCallbacks;
  /** 受控视图模式；不传则由组件内部管理 */
  mode?: OverviewViewMode;
  defaultMode?: OverviewViewMode;
  onModeChange?: (mode: OverviewViewMode) => void;
  /** 可选自定义 Agent 图标 */
  renderAgentIcon?: (agent: AgentProgress, animate: boolean) => React.ReactNode;
  /** 强制深色主题（无需依赖祖先 .dark） */
  dark?: boolean;
  className?: string;
}

export function OverviewPanel({
  task,
  agents,
  callbacks,
  mode: modeProp,
  defaultMode = "bus",
  onModeChange,
  renderAgentIcon,
  dark = false,
  className,
}: OverviewPanelProps) {
  const [modeInternal, setModeInternal] =
    React.useState<OverviewViewMode>(defaultMode);

  const mode = modeProp ?? modeInternal;
  const setMode = (next: OverviewViewMode) => {
    onModeChange?.(next);
    if (modeProp === undefined) setModeInternal(next);
  };

  const working =
    task.state === "running" &&
    task.stages.some((stage) => stage.state === "running");
  const status = working
    ? "working"
    : task.state === "done"
      ? "done"
      : task.state === "failed"
        ? "error"
        : "idle";

  const rootClass = [
    "constella-ov",
    dark ? "constella-ov--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      className={rootClass}
      data-slot="overview-panel"
      aria-label={`任务总览：${task.title}`}
    >
      <header className="constella-ov__header">
        <div className="constella-ov__header-main">
          <div className="constella-ov__title-row">
            <h2 className="constella-ov__title" title={task.title}>
              {task.title}
            </h2>
            {task.rehearsal ? (
              <span
                className="constella-ov__rehearsal-tag"
                title="只记账演练模式，未实际叫醒 Agent"
              >
                演练
              </span>
            ) : null}
            {task.state === "failed" ? (
              <span className="constella-ov__state-tag" data-state="failed">
                已出错
              </span>
            ) : task.state === "paused" ? (
              <span className="constella-ov__state-tag" data-state="paused">
                已暂停
              </span>
            ) : null}
          </div>

          <div className="constella-ov__progress-chip">
            <ThinkingIcon className="constella-ov__task-icon" status={status} />
            <span className="constella-ov__progress-text">
              {working
                ? "进行中"
                : task.state === "done"
                  ? "已完成"
                  : task.state === "running"
                    ? "等待中"
                    : "当前任务"}
              {working &&
                task.startedAt !== undefined &&
                Number.isFinite(task.startedAt) && (
                  <>
                    {" "}
                    · <ElapsedTime startedAt={task.startedAt} />
                  </>
                )}
            </span>
          </div>
        </div>

        <div className="constella-ov__header-actions">
          <div
            className="constella-ov__seg"
            role="tablist"
            aria-label="总览视图切换"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "bus"}
              className="constella-ov__seg-btn"
              data-active={mode === "bus" ? "true" : "false"}
              onClick={() => setMode("bus")}
            >
              总线
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "lane"}
              className="constella-ov__seg-btn"
              data-active={mode === "lane" ? "true" : "false"}
              onClick={() => setMode("lane")}
            >
              泳道
            </button>
          </div>

          {callbacks?.onClose ? (
            <button
              type="button"
              className="constella-ov__close-btn"
              aria-label="关闭任务总览"
              title="关闭"
              onClick={callbacks.onClose}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 4L12 12M12 4L4 12"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : null}
        </div>
      </header>

      <div className="constella-ov__body">
        {mode === "bus" ? (
          <BusView
            stages={task.stages}
            agents={agents}
            renderAgentIcon={renderAgentIcon}
          />
        ) : (
          <LaneView
            events={task.events}
            agents={agents}
            onOpenEvent={callbacks?.onOpenEvent}
            renderAgentIcon={renderAgentIcon}
            resetKey={task.id}
          />
        )}
      </div>
    </section>
  );
}
