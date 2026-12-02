import * as React from "react";
import { displayNameForId } from "../../chat/members";
import { agentAccentVar } from "./helpers";
import type { AgentProgress, Stage } from "./types";

export interface BusViewProps {
  stages: readonly Stage[];
  agents: readonly AgentProgress[];
  renderAgentIcon?: (agent: AgentProgress, animate: boolean) => React.ReactNode;
  className?: string;
}

interface BusEdge {
  id: string;
  fromId: string;
  toId: string;
  fromState: Stage["state"];
  toState: Stage["state"];
}

interface BoxCoords {
  topX: number;
  topY: number;
  bottomX: number;
  bottomY: number;
}

interface MeasuredGraph {
  width: number;
  height: number;
  boxes: Record<string, BoxCoords>;
}

/** 按 after 关系将阶段分层（从上往下），支持分叉与汇合，并防御环路 */
function computeBusLayers(stages: readonly Stage[]): {
  layers: Stage[][];
  edges: BusEdge[];
} {
  const byId = new Map<string, Stage>();
  for (const s of stages) byId.set(s.id, s);

  const depthMemo = new Map<string, number>();
  const visiting = new Set<string>();

  const getDepth = (id: string): number => {
    const cached = depthMemo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;

    visiting.add(id);
    const stage = byId.get(id);
    let depth = 0;
    if (stage) {
      const validParents = stage.after.filter((pid) => byId.has(pid));
      if (validParents.length > 0) {
        depth = 1 + Math.max(...validParents.map((pid) => getDepth(pid)));
      }
    }
    visiting.delete(id);
    depthMemo.set(id, depth);
    return depth;
  };

  const layerMap = new Map<number, Stage[]>();
  let maxDepth = 0;
  const edges: BusEdge[] = [];

  for (const s of stages) {
    const d = getDepth(s.id);
    if (d > maxDepth) maxDepth = d;
    const bucket = layerMap.get(d) ?? [];
    bucket.push(s);
    layerMap.set(d, bucket);

    for (const pid of s.after) {
      const parent = byId.get(pid);
      if (!parent) continue;
      edges.push({
        id: `${parent.id}->${s.id}`,
        fromId: parent.id,
        toId: s.id,
        fromState: parent.state,
        toState: s.state,
      });
    }
  }

  const layers: Stage[][] = [];
  for (let i = 0; i <= maxDepth; i += 1) {
    const row = layerMap.get(i);
    if (row && row.length > 0) layers.push(row);
  }

  return { layers, edges };
}

function softCurvePath(x1: number, y1: number, x2: number, y2: number): string {
  if (Math.abs(x1 - x2) < 0.8) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const dy = Math.max(18, y2 - y1);
  const c = dy * 0.54;
  return `M ${x1} ${y1} C ${x1} ${y1 + c}, ${x2} ${y2 - c}, ${x2} ${y2}`;
}

function edgeTone(edge: BusEdge): "done" | "running" | "waiting" | "failed" {
  if (edge.fromState === "failed" || edge.toState === "failed") return "failed";
  if (edge.toState === "running") return "running";
  if (
    edge.fromState === "done" &&
    (edge.toState === "done" || edge.toState === "waiting")
  ) {
    return "done";
  }
  return "waiting";
}

function StageStateMark({ state }: { state: Stage["state"] }) {
  switch (state) {
    case "done":
      return (
        <span
          className="constella-ov__stage-mark constella-ov__stage-mark--done"
          aria-label="已完成"
          title="已完成"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3.5 8.5L6.5 11.5L12.5 5"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      );
    case "running":
      return (
        <span className="constella-ov__stage-pill" data-state="running">
          <span className="constella-ov__stage-pulse" aria-hidden="true" />
          进行中
        </span>
      );
    case "waiting":
      return (
        <span className="constella-ov__stage-pill" data-state="waiting">
          待汇合
        </span>
      );
    case "failed":
      return (
        <span className="constella-ov__stage-pill" data-state="failed">
          出错
        </span>
      );
  }
}

export function BusView({
  stages,
  agents,
  renderAgentIcon,
  className,
}: BusViewProps) {
  const animatedStages = new Set(stages.slice(0, 6).map((stage) => stage.id));
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const cardRefs = React.useRef<Map<string, HTMLDivElement>>(new Map());
  const [hoverStageId, setHoverStageId] = React.useState<string | null>(null);
  const [measured, setMeasured] = React.useState<MeasuredGraph>({
    width: 0,
    height: 0,
    boxes: {},
  });

  const agentById = React.useMemo(
    () => new Map(agents.map((a) => [a.memberId, a])),
    [agents],
  );

  const { layers, edges } = React.useMemo(
    () => computeBusLayers(stages),
    [stages],
  );

  const relatedStageIds = React.useMemo(() => {
    if (!hoverStageId) return null;
    const set = new Set<string>([hoverStageId]);
    for (const e of edges) {
      if (e.fromId === hoverStageId) set.add(e.toId);
      if (e.toId === hoverStageId) set.add(e.fromId);
    }
    return set;
  }, [hoverStageId, edges]);

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const measure = () => {
      const canvasRect = canvas.getBoundingClientRect();
      const nextBoxes: Record<string, BoxCoords> = {};
      for (const s of stages) {
        const el = cardRefs.current.get(s.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        nextBoxes[s.id] = {
          topX: r.left - canvasRect.left + r.width / 2,
          topY: r.top - canvasRect.top,
          bottomX: r.left - canvasRect.left + r.width / 2,
          bottomY: r.bottom - canvasRect.top,
        };
      }

      const nextW = Math.round(canvasRect.width);
      const nextH = Math.round(canvasRect.height);

      setMeasured((prev) => {
        if (
          prev.width === nextW &&
          prev.height === nextH &&
          Object.keys(prev.boxes).length === Object.keys(nextBoxes).length
        ) {
          let same = true;
          for (const k of Object.keys(nextBoxes)) {
            const a = prev.boxes[k];
            const b = nextBoxes[k];
            if (
              !a ||
              !b ||
              Math.abs(a.topX - b.topX) > 0.5 ||
              Math.abs(a.topY - b.topY) > 0.5 ||
              Math.abs(a.bottomY - b.bottomY) > 0.5
            ) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return { width: nextW, height: nextH, boxes: nextBoxes };
      });
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [stages]);

  if (stages.length === 0) {
    return (
      <div
        className={["constella-ov__empty", className ?? ""]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="constella-ov__empty-title">暂无阶段进度</div>
        <div className="constella-ov__empty-sub">
          主管拆解步骤后，这里会按分叉与汇合绘制任务主干
        </div>
      </div>
    );
  }

  return (
    <div
      className={["constella-ov__bus-scroll", className ?? ""]
        .filter(Boolean)
        .join(" ")}
      data-slot="bus-view"
    >
      <div className="constella-ov__bus-canvas" ref={canvasRef}>
        {measured.width > 0 && measured.height > 0 ? (
          <svg
            className="constella-ov__bus-svg"
            width={measured.width}
            height={measured.height}
            aria-hidden="true"
          >
            {edges.map((edge) => {
              const from = measured.boxes[edge.fromId];
              const to = measured.boxes[edge.toId];
              if (!from || !to) return null;
              const tone = edgeTone(edge);
              const isRelated =
                hoverStageId !== null &&
                (edge.fromId === hoverStageId || edge.toId === hoverStageId);
              const isDimmed = hoverStageId !== null && !isRelated;
              return (
                <g
                  key={edge.id}
                  className="constella-ov__bus-edge-group"
                  data-tone={tone}
                  data-related={isRelated ? "true" : "false"}
                  data-dimmed={isDimmed ? "true" : "false"}
                >
                  <path
                    className="constella-ov__bus-edge"
                    d={softCurvePath(
                      from.bottomX,
                      from.bottomY + 1,
                      to.topX,
                      to.topY - 1,
                    )}
                  />
                </g>
              );
            })}
            {/* 去重后的柔和小锚点，避免分叉/汇合点叠出尖刺 */}
            {Array.from(
              new Map(
                edges.flatMap((edge) => {
                  const from = measured.boxes[edge.fromId];
                  const to = measured.boxes[edge.toId];
                  if (!from || !to) return [];
                  const tone = edgeTone(edge);
                  return [
                    [
                      `out-${edge.fromId}`,
                      { cx: from.bottomX, cy: from.bottomY + 1, tone },
                    ],
                    [`in-${edge.toId}`, { cx: to.topX, cy: to.topY - 1, tone }],
                  ];
                }),
              ).entries(),
            ).map(([key, pt]) => (
              <circle
                key={key}
                className="constella-ov__bus-anchor"
                data-tone={pt.tone}
                cx={pt.cx}
                cy={pt.cy}
                r={3}
              />
            ))}
          </svg>
        ) : null}

        <div className="constella-ov__bus-layers">
          {layers.map((row, layerIdx) => {
            const isParallel = row.length > 1;
            return (
              <div
                key={`layer-${layerIdx}`}
                className="constella-ov__bus-row"
                data-parallel={isParallel ? "true" : "false"}
                style={
                  isParallel
                    ? {
                        gridTemplateColumns: `repeat(${row.length}, minmax(156px, 1fr))`,
                      }
                    : undefined
                }
              >
                {row.map((stage) => {
                  const agent = agentById.get(stage.actor);
                  const accent = agentAccentVar(agent?.kind ?? "other");
                  const isFocused = hoverStageId === stage.id;
                  const isDimmed =
                    relatedStageIds !== null && !relatedStageIds.has(stage.id);
                  const isMerge = stage.after.length > 1;

                  return (
                    <div
                      key={stage.id}
                      ref={(el) => {
                        if (el) cardRefs.current.set(stage.id, el);
                        else cardRefs.current.delete(stage.id);
                      }}
                      className="constella-ov__stage-card"
                      data-state={stage.state}
                      data-merge={isMerge ? "true" : "false"}
                      data-focused={isFocused ? "true" : "false"}
                      data-dimmed={isDimmed ? "true" : "false"}
                      style={
                        { "--stage-accent": accent } as React.CSSProperties
                      }
                      onMouseEnter={() => setHoverStageId(stage.id)}
                      onMouseLeave={() =>
                        setHoverStageId((cur) =>
                          cur === stage.id ? null : cur,
                        )
                      }
                    >
                      <div className="constella-ov__stage-head">
                        <span className="constella-ov__stage-actor">
                          {agent && renderAgentIcon ? (
                            renderAgentIcon(agent, animatedStages.has(stage.id))
                          ) : (
                            <span
                              className="constella-ov__stage-dot"
                              aria-hidden="true"
                            />
                          )}
                          <span className="constella-ov__stage-actor-name">
                            {agent
                              ? displayNameForId(agent.memberId, agent.name)
                              : displayNameForId(stage.actor)}
                          </span>
                        </span>
                        <StageStateMark state={stage.state} />
                      </div>
                      <p className="constella-ov__stage-summary">
                        {stage.summary}
                      </p>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
