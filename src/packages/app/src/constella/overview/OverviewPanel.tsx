import * as React from "react";
import { BusView } from "./BusView";
import { clampPercent } from "./helpers";
import { LaneView } from "./LaneView";
import { ProgressRing, type ProgressRingStatus } from "./ProgressRing";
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

function taskStateToRingStatus(task: Task): ProgressRingStatus {
  switch (task.state) {
    case "done":
      return "done";
    case "failed":
      return "error";
    case "paused":
      return "paused";
    default:
      return "working";
  }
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
  const [laneFitVersion, setLaneFitVersion] = React.useState(0);
  const [laneZoomed, setLaneZoomed] = React.useState(false);

  const mode = modeProp ?? modeInternal;
  const setMode = (next: OverviewViewMode) => {
    onModeChange?.(next);
    if (modeProp === undefined) setModeInternal(next);
  };

  const ringStatus = taskStateToRingStatus(task);
  const roundedPercent =
    task.state === "done" ? 100 : Math.round(clampPercent(task.percent));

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
            <ProgressRing
              percent={roundedPercent}
              status={ringStatus}
              size={24}
              strokeWidth={3}
              ariaLabel={`当前任务，约 ${roundedPercent}%`}
            />
            <span className="constella-ov__progress-text">
              当前任务 · 约 {roundedPercent}%
            </span>
          </div>
        </div>

        <div className="constella-ov__header-actions">
          {mode === "lane" ? (
            <button
              type="button"
              className="constella-ov__fit-btn"
              data-zoomed={laneZoomed ? "true" : "false"}
              disabled={task.events.length === 0}
              title="适应全部记录（也可双击时间区域空白处）"
              onClick={() => setLaneFitVersion((v) => v + 1)}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2.5 5.5V3.5C2.5 2.95 2.95 2.5 3.5 2.5H5.5M10.5 2.5H12.5C13.05 2.5 13.5 2.95 13.5 3.5V5.5M13.5 10.5V12.5C13.5 13.05 13.05 13.5 12.5 13.5H10.5M5.5 13.5H3.5C2.95 13.5 2.5 13.05 2.5 12.5V10.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>适应全部</span>
            </button>
          ) : null}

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
            fitRequestKey={laneFitVersion}
            showFitButton={false}
            onZoomStateChange={setLaneZoomed}
          />
        )}
      </div>
    </section>
  );
}
