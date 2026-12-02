import * as React from "react";
import { displayNameForId } from "../../chat/members";
import {
  agentAccentVar,
  agentInitials,
  formatClock,
  formatTokens,
} from "./helpers";
import type { AgentProgress, LaneEvent } from "./types";

export interface LaneViewProps {
  events: readonly LaneEvent[];
  agents: readonly AgentProgress[];
  onOpenEvent?: (eventId: string) => void;
  renderAgentIcon?: (agent: AgentProgress, animate: boolean) => React.ReactNode;
  className?: string;
}

interface PositionedEvent {
  event: LaneEvent;
  pct: number;
  timeMs: number;
}

interface LaneRowData {
  agent: AgentProgress;
  events: PositionedEvent[];
  tokensTotal: number;
}

const KIND_LABELS: Record<NonNullable<LaneEvent["kind"]>, string> = {
  work: "推进",
  message: "沟通",
  handoff: "交接",
  error: "异常",
};

function DefaultAgentAvatar({ agent }: { agent: AgentProgress }) {
  const accent = agentAccentVar(agent.kind);
  return (
    <span
      className="constella-ov__lane-avatar"
      style={{ "--lane-accent": accent } as React.CSSProperties}
      aria-hidden="true"
    >
      {agentInitials(displayNameForId(agent.memberId, agent.name))}
    </span>
  );
}

/** 将同一泳道上时间极近的小点轻轻拉开，避免重叠难悬停 */
function spreadLaneDots(items: PositionedEvent[]): PositionedEvent[] {
  if (items.length <= 1) return items;
  const sorted = [...items].sort((a, b) => a.pct - b.pct);
  const minGap = 4.6;
  const result = sorted.map((it) => ({ ...it }));

  for (let i = 1; i < result.length; i += 1) {
    const prev = result[i - 1];
    const curr = result[i];
    if (prev && curr && curr.pct - prev.pct < minGap) {
      curr.pct = Math.min(96, prev.pct + minGap);
    }
  }
  // 如果末项贴右界，反向回推一次
  for (let i = result.length - 2; i >= 0; i -= 1) {
    const curr = result[i];
    const next = result[i + 1];
    if (curr && next && next.pct - curr.pct < minGap) {
      curr.pct = Math.max(4, next.pct - minGap);
    }
  }
  return result;
}

export function LaneView({
  events,
  agents,
  onOpenEvent,
  renderAgentIcon,
  className,
}: LaneViewProps) {
  const [activeEventId, setActiveEventId] = React.useState<string | null>(null);

  const { rows, ticks, totalTokens } = React.useMemo(() => {
    const parsedTimes = events
      .map((ev) => new Date(ev.at).getTime())
      .filter((t) => Number.isFinite(t));

    const minT = parsedTimes.length > 0 ? Math.min(...parsedTimes) : 0;
    const maxT = parsedTimes.length > 0 ? Math.max(...parsedTimes) : 0;
    const span = maxT - minT;

    const toPct = (iso: string): { pct: number; timeMs: number } => {
      const t = new Date(iso).getTime();
      if (!Number.isFinite(t) || span <= 0) {
        return { pct: 50, timeMs: Number.isFinite(t) ? t : 0 };
      }
      return { pct: 6 + ((t - minT) / span) * 88, timeMs: t };
    };

    const tickList: Array<{ pct: number; label: string }> = [];
    if (parsedTimes.length > 0) {
      if (span <= 0) {
        tickList.push({
          pct: 50,
          label: formatClock(new Date(minT).toISOString()),
        });
      } else {
        const steps = 3;
        for (let i = 0; i <= steps; i += 1) {
          const ratio = i / steps;
          const t = minT + span * ratio;
          tickList.push({
            pct: 6 + ratio * 88,
            label: formatClock(new Date(t).toISOString()),
          });
        }
      }
    }

    // 保留 agents 顺序，同时兜底 events 中出现但不在 agents 里的 actor
    const agentList: AgentProgress[] = [...agents];
    const knownIds = new Set(agentList.map((a) => a.memberId));
    for (const ev of events) {
      if (!knownIds.has(ev.actor)) {
        knownIds.add(ev.actor);
        agentList.push({
          memberId: ev.actor,
          name: displayNameForId(ev.actor),
          kind: "other",
          status: "idle",
        });
      }
    }

    const eventsByActor = new Map<string, PositionedEvent[]>();
    for (const ev of events) {
      const { pct, timeMs } = toPct(ev.at);
      const list = eventsByActor.get(ev.actor) ?? [];
      list.push({ event: ev, pct, timeMs });
      eventsByActor.set(ev.actor, list);
    }

    let grandTotal = 0;
    const laneRows: LaneRowData[] = agentList.map((agent) => {
      const raw = eventsByActor.get(agent.memberId) ?? [];
      const positioned = spreadLaneDots(raw);
      const eventTokenSum = raw.reduce(
        (acc, it) =>
          acc + (typeof it.event.tokens === "number" ? it.event.tokens : 0),
        0,
      );
      const tokensTotal =
        agent.tokensUsed !== undefined ? agent.tokensUsed : eventTokenSum;
      grandTotal += tokensTotal;
      return { agent, events: positioned, tokensTotal };
    });

    return { rows: laneRows, ticks: tickList, totalTokens: grandTotal };
  }, [events, agents]);

  if (rows.length === 0) {
    return (
      <div
        className={["constella-ov__empty", className ?? ""]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="constella-ov__empty-title">暂无成员泳道</div>
        <div className="constella-ov__empty-sub">
          有成员参与任务后，这里会按时间轴记录每一步动作与 token 消耗
        </div>
      </div>
    );
  }

  return (
    <div
      className={["constella-ov__lane-root", className ?? ""]
        .filter(Boolean)
        .join(" ")}
      data-slot="lane-view"
    >
      {/* 顶部时间刻度 */}
      <div className="constella-ov__lane-axis-row" aria-hidden="true">
        <div className="constella-ov__lane-col-head">成员</div>
        <div className="constella-ov__lane-axis">
          {ticks.map((tick, idx) => (
            <span
              key={`${tick.label}-${idx}`}
              className="constella-ov__lane-tick"
              style={{ left: `${tick.pct}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
        <div className="constella-ov__lane-col-head constella-ov__lane-col-head--right">
          本任务 Token
        </div>
      </div>

      {/* 各 Agent 泳道 */}
      <div className="constella-ov__lane-body">
        {rows.map((row, rowIndex) => {
          const agentName = displayNameForId(
            row.agent.memberId,
            row.agent.name,
          );
          const accent = agentAccentVar(row.agent.kind);
          const isFirstRow = rowIndex === 0;
          return (
            <div
              key={row.agent.memberId}
              className="constella-ov__lane-row"
              style={{ "--lane-accent": accent } as React.CSSProperties}
            >
              <div className="constella-ov__lane-agent">
                <span className="constella-ov__lane-icon-slot">
                  {renderAgentIcon ? (
                    renderAgentIcon(row.agent, rowIndex < 6)
                  ) : (
                    <DefaultAgentAvatar agent={row.agent} />
                  )}
                </span>
                <span className="constella-ov__lane-agent-meta">
                  <span className="constella-ov__lane-agent-name">
                    {agentName}
                  </span>
                  {row.agent.isSupervisor ? (
                    <span className="constella-ov__lane-role">主管</span>
                  ) : null}
                </span>
              </div>

              <div className="constella-ov__lane-track">
                {/* 纵向参考刻度线 */}
                {ticks.map((tick, idx) => (
                  <span
                    key={`g-${idx}`}
                    className="constella-ov__lane-gridline"
                    style={{ left: `${tick.pct}%` }}
                    aria-hidden="true"
                  />
                ))}
                <span className="constella-ov__lane-rail" aria-hidden="true" />

                {row.events.map(({ event, pct }) => {
                  const kind = event.kind ?? "work";
                  const isActive = activeEventId === event.id;
                  const align =
                    pct < 22 ? "left" : pct > 78 ? "right" : "center";
                  const placement = isFirstRow ? "bottom" : "top";
                  const hasTokens =
                    typeof event.tokens === "number" && event.tokens > 0;

                  return (
                    <div
                      key={event.id}
                      className="constella-ov__lane-point"
                      style={{ left: `${pct}%` }}
                      data-active={isActive ? "true" : "false"}
                    >
                      <button
                        type="button"
                        className="constella-ov__lane-dot-btn"
                        data-kind={kind}
                        aria-label={`${agentName} ${formatClock(event.at)}：${event.oneLine}${
                          hasTokens
                            ? `（${formatTokens(event.tokens)} tokens）`
                            : ""
                        }`}
                        onMouseEnter={() => setActiveEventId(event.id)}
                        onMouseLeave={() =>
                          setActiveEventId((cur) =>
                            cur === event.id ? null : cur,
                          )
                        }
                        onFocus={() => setActiveEventId(event.id)}
                        onBlur={() =>
                          setActiveEventId((cur) =>
                            cur === event.id ? null : cur,
                          )
                        }
                        onClick={() => onOpenEvent?.(event.id)}
                      >
                        <span
                          className="constella-ov__lane-dot"
                          data-kind={kind}
                        />
                      </button>

                      <div
                        className="constella-ov__lane-tip"
                        role="tooltip"
                        data-align={align}
                        data-placement={placement}
                        data-visible={isActive ? "true" : "false"}
                      >
                        <div className="constella-ov__lane-tip-line">
                          {event.oneLine}
                        </div>
                        <div className="constella-ov__lane-tip-meta">
                          <span>{formatClock(event.at)}</span>
                          <span
                            className="constella-ov__lane-tip-kind"
                            data-kind={kind}
                          >
                            {KIND_LABELS[kind]}
                          </span>
                          {hasTokens ? (
                            <span className="constella-ov__lane-tip-tokens">
                              {formatTokens(event.tokens)} tokens
                              {event.costUsd !== undefined &&
                                ` · US$${event.costUsd.toFixed(4)}`}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="constella-ov__lane-tokens"
                title={
                  row.tokensTotal > 0
                    ? `${agentName} 本任务累计 ${row.tokensTotal.toLocaleString("en-US")} tokens`
                    : `${agentName} 暂无 token 记录`
                }
              >
                <span className="constella-ov__lane-tokens-val">
                  {formatTokens(row.tokensTotal)}
                </span>
                {row.tokensTotal > 0 ? (
                  <span className="constella-ov__lane-tokens-unit">tok</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部图例 + 汇总 */}
      <div className="constella-ov__lane-footer">
        <div className="constella-ov__lane-legend" aria-label="事件类型说明">
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="work" />
            推进
          </span>
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="message" />
            沟通
          </span>
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="handoff" />
            交接
          </span>
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="error" />
            异常
          </span>
        </div>
        <div className="constella-ov__lane-total">
          <span>共 {events.length} 条记录</span>
          <span className="constella-ov__lane-total-sep" aria-hidden="true">
            ·
          </span>
          <span>合计 {formatTokens(totalTokens)} tokens</span>
        </div>
      </div>
    </div>
  );
}
