import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  GitBranch,
  Hand,
  Lock,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import * as React from "react";
import { formatClock, stripFlowActorPrefix } from "./format";
import { kindAccentVar, kindColorClass, memberById } from "./members";
import type { FlowNode, FlowNodeState, Member } from "./types";

export type FlowViewMode = "main" | "all";

export interface FlowPanelProps {
  nodes: readonly FlowNode[];
  members: readonly Member[];
  onOpenMessage: (messageId: string) => void;
  /** Controlled view mode; omit for internal state. */
  mode?: FlowViewMode;
  defaultMode?: FlowViewMode;
  onModeChange?: (mode: FlowViewMode) => void;
  lockLatest?: boolean;
  defaultLockLatest?: boolean;
  onLockLatestChange?: (lock: boolean) => void;
  title?: string;
  onClose?: () => void;
}

const ACK_RE = /^(ack|收到|ok|好的|嗯|确认收到)[.!！。]?$/iu;
const MAX_LANES = 4;
const LANE_STEP = 14;
const DOT_CENTER_OFFSET_Y = 19;

const STATE_META: Record<
  FlowNodeState,
  { label: string; icon: React.ReactNode } | null
> = {
  done: null,
  running: { label: "进行中", icon: <Zap size={11} aria-hidden="true" /> },
  waiting: { label: "等待中", icon: <Clock size={11} aria-hidden="true" /> },
  "needs-approval": {
    label: "待拍板",
    icon: <Hand size={11} aria-hidden="true" />,
  },
  blocked: { label: "受阻", icon: <Ban size={11} aria-hidden="true" /> },
  failed: {
    label: "发送失败",
    icon: <AlertCircle size={11} aria-hidden="true" />,
  },
};

function cleanNodeText(node: FlowNode, members: readonly Member[]): string {
  const actorName = memberById(members, node.actor)?.name ?? node.actor;
  return stripFlowActorPrefix(node.text, actorName, node.actor);
}

function isTrivialAck(node: FlowNode): boolean {
  const raw = node.text.trim();
  // Strip any leading "Actor → Target：" even without member list
  const stripped = raw.replace(
    /^[^\n：:]{1,40}(?:→|->|=>|⟶)[^\n：:]{1,48}[：:]\s*/u,
    "",
  );
  if (ACK_RE.test(raw) || ACK_RE.test(stripped)) return true;
  return /确认收到|仅确认|\back\b/iu.test(stripped) && stripped.length < 32;
}

/** 主线：有子节点 / 非平凡 ACK / 活跃状态 / 最新链路祖先。 */
export function selectMainline(nodes: readonly FlowNode[]): FlowNode[] {
  if (nodes.length === 0) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string, string[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n.id);
    children.set(n.parentId, list);
  }

  const activeStates = new Set<FlowNodeState>([
    "running",
    "waiting",
    "needs-approval",
    "blocked",
    "failed",
  ]);

  const keep = new Set<string>();
  for (const n of nodes) {
    const hasKids = (children.get(n.id)?.length ?? 0) > 0;
    if (hasKids || activeStates.has(n.state) || !isTrivialAck(n)) {
      keep.add(n.id);
    }
  }

  // Always keep the chronological latest node + its ancestors.
  const latest = [...nodes].sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  )[nodes.length - 1];
  if (latest) {
    let cur: FlowNode | undefined = latest;
    while (cur) {
      keep.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }

  // Pull ancestors of kept nodes so edges stay connected.
  for (const id of [...keep]) {
    let cur = byId.get(id);
    while (cur?.parentId) {
      keep.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
  }

  return nodes.filter((n) => keep.has(n.id));
}

function relatedIds(
  nodes: readonly FlowNode[],
  focusId: string,
): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string, string[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n.id);
    children.set(n.parentId, list);
  }
  const out = new Set<string>();
  let cur = byId.get(focusId);
  while (cur) {
    out.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  const stack = [focusId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id) continue;
    out.add(id);
    for (const c of children.get(id) ?? []) stack.push(c);
  }
  return out;
}

interface FlowEdge {
  id: string;
  parentId: string;
  childId: string;
  fromLane: number;
  toLane: number;
}

interface FlowGraphLayout {
  laneById: Map<string, number>;
  edges: FlowEdge[];
  maxLane: number;
  railWidth: number;
  laneX: (lane: number) => number;
}

/**
 * Interval-based lane assignment strictly following explicit `parentId` links.
 * Nodes without a visible parent start a clean root dot with no incoming edge.
 */
function computeFlowLayout(visible: readonly FlowNode[]): FlowGraphLayout {
  const indexById = new Map<string, number>();
  visible.forEach((n, idx) => indexById.set(n.id, idx));

  const laneById = new Map<string, number>();
  const edges: FlowEdge[] = [];
  const occupied: Array<Array<{ from: number; to: number }>> = Array.from(
    { length: MAX_LANES },
    () => [],
  );

  const isLaneFree = (
    lane: number,
    startExclusive: number,
    endInclusive: number,
  ): boolean => {
    const intervals = occupied[lane];
    if (!intervals) return false;
    for (const iv of intervals) {
      if (iv.from <= endInclusive && iv.to > startExclusive) {
        return false;
      }
    }
    return true;
  };

  const reserve = (lane: number, from: number, to: number) => {
    const intervals = occupied[lane];
    if (intervals) intervals.push({ from, to });
  };

  let maxLane = 0;

  for (let i = 0; i < visible.length; i += 1) {
    const node = visible[i];
    if (!node) continue;
    const pIdx =
      node.parentId !== undefined ? indexById.get(node.parentId) : undefined;

    let assignedLane = MAX_LANES - 1;

    if (pIdx !== undefined && pIdx < i && node.parentId !== undefined) {
      const parentLane = laneById.get(node.parentId) ?? 0;
      if (isLaneFree(parentLane, pIdx, i)) {
        assignedLane = parentLane;
      } else {
        for (let l = 0; l < MAX_LANES; l += 1) {
          if (isLaneFree(l, pIdx, i)) {
            assignedLane = l;
            break;
          }
        }
      }
      reserve(assignedLane, pIdx, i);
      edges.push({
        id: `${node.parentId}->${node.id}`,
        parentId: node.parentId,
        childId: node.id,
        fromLane: parentLane,
        toLane: assignedLane,
      });
    } else {
      for (let l = 0; l < MAX_LANES; l += 1) {
        if (isLaneFree(l, i - 1, i)) {
          assignedLane = l;
          break;
        }
      }
      reserve(assignedLane, i, i);
    }

    laneById.set(node.id, assignedLane);
    if (assignedLane > maxLane) maxLane = assignedLane;
  }

  const hasBranches = maxLane > 0;
  const basePad = hasBranches ? 9 : 11;
  const railWidth = hasBranches ? basePad + maxLane * LANE_STEP + 11 : 22;
  const laneX = (lane: number) => basePad + lane * LANE_STEP;

  return { laneById, edges, maxLane, railWidth, laneX };
}

function edgePath(x1: number, y1: number, x2: number, y2: number): string {
  if (Math.abs(x1 - x2) < 0.5) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const dy = Math.max(8, y2 - y1);
  const bendH = Math.min(24, Math.max(14, dy * 0.42));
  const c1y = y1 + bendH * 0.72;
  const c2y = y1 + bendH * 0.28;
  const midY = y1 + bendH;
  return `M ${x1} ${y1} C ${x1} ${c1y} ${x2} ${c2y} ${x2} ${midY} L ${x2} ${y2}`;
}

type CapsuleSeverity =
  | "blocked"
  | "needs-approval"
  | "running"
  | "waiting"
  | "idle";

interface StatusCapsuleInfo {
  severity: CapsuleSeverity;
  badge: string;
  detail: string;
  targetMessageId?: string;
}

function buildStatusCapsule(
  nodes: readonly FlowNode[],
  members: readonly Member[],
): StatusCapsuleInfo {
  const blocked = nodes.find((n) => n.state === "blocked");
  if (blocked) {
    const actor = memberById(members, blocked.actor)?.name ?? blocked.actor;
    const text = cleanNodeText(blocked, members);
    return {
      severity: "blocked",
      badge: "当前卡点",
      detail: `${actor}：${text || "流程受阻"}`,
      targetMessageId: blocked.messageId ?? blocked.id,
    };
  }

  const need = nodes.find((n) => n.state === "needs-approval");
  if (need) {
    const actor = memberById(members, need.actor)?.name ?? need.actor;
    const text = cleanNodeText(need, members);
    return {
      severity: "needs-approval",
      badge: "待拍板",
      detail: `${actor}：${text || "等待确认"}`,
      targetMessageId: need.messageId ?? need.id,
    };
  }

  const running = nodes.filter((n) => n.state === "running");
  const firstRunning = running[0];
  if (firstRunning) {
    const actors = running
      .map((n) => memberById(members, n.actor)?.name ?? n.actor)
      .filter((v, i, arr) => arr.indexOf(v) === i);
    return {
      severity: "running",
      badge: "进行中",
      detail: `${actors.join("、")} 正在推进`,
      targetMessageId: firstRunning.messageId ?? firstRunning.id,
    };
  }

  const waiting = nodes.filter((n) => n.state === "waiting");
  const firstWaiting = waiting[0];
  if (firstWaiting) {
    const actor =
      memberById(members, firstWaiting.actor)?.name ?? firstWaiting.actor;
    return {
      severity: "waiting",
      badge: "等待中",
      detail:
        waiting.length > 1
          ? `${waiting.length} 项待响应`
          : `${actor} 等待回复`,
      targetMessageId: firstWaiting.messageId ?? firstWaiting.id,
    };
  }

  return {
    severity: "idle",
    badge: nodes.length > 0 ? "已闭环" : "就绪",
    detail: nodes.length > 0 ? "暂无进行中的节点" : "等待新消息生成流程",
  };
}

function CapsuleIcon({ severity }: { severity: CapsuleSeverity }) {
  switch (severity) {
    case "blocked":
      return <Ban size={13} aria-hidden="true" />;
    case "needs-approval":
      return <Hand size={13} aria-hidden="true" />;
    case "running":
      return <Zap size={13} aria-hidden="true" />;
    case "waiting":
      return <Clock size={13} aria-hidden="true" />;
    default:
      return <CheckCircle2 size={13} aria-hidden="true" />;
  }
}

export function FlowPanel({
  nodes,
  members,
  onOpenMessage,
  mode: modeProp,
  defaultMode = "main",
  onModeChange,
  lockLatest: lockProp,
  defaultLockLatest = true,
  onLockLatestChange,
  title = "实时流程",
  onClose,
}: FlowPanelProps) {
  const [modeInternal, setModeInternal] =
    React.useState<FlowViewMode>(defaultMode);
  const [lockInternal, setLockInternal] = React.useState(defaultLockLatest);
  const [hoverId, setHoverId] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const listContainerRef = React.useRef<HTMLDivElement>(null);
  const rowRefs = React.useRef<Map<string, HTMLDivElement>>(new Map());
  const [coords, setCoords] = React.useState<{
    height: number;
    yById: Record<string, number>;
  }>({ height: 0, yById: {} });

  const mode = modeProp ?? modeInternal;
  const lockLatest = lockProp ?? lockInternal;

  const setMode = (m: FlowViewMode) => {
    onModeChange?.(m);
    if (modeProp === undefined) setModeInternal(m);
  };
  const setLock = (v: boolean) => {
    onLockLatestChange?.(v);
    if (lockProp === undefined) setLockInternal(v);
  };

  const sorted = React.useMemo(
    () =>
      [...nodes].sort(
        (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
      ),
    [nodes],
  );

  const visible = React.useMemo(
    () => (mode === "main" ? selectMainline(sorted) : sorted),
    [mode, sorted],
  );

  const hiddenAckCount = sorted.length - visible.length;

  const graph = React.useMemo(() => computeFlowLayout(visible), [visible]);

  const activeHoverId = React.useMemo(
    () =>
      hoverId !== null && visible.some((n) => n.id === hoverId)
        ? hoverId
        : null,
    [hoverId, visible],
  );

  const hoverRelated = React.useMemo(
    () => (activeHoverId ? relatedIds(visible, activeHoverId) : null),
    [activeHoverId, visible],
  );

  const capsule = React.useMemo(
    () => buildStatusCapsule(sorted, members),
    [sorted, members],
  );

  React.useLayoutEffect(() => {
    const container = listContainerRef.current;
    if (!container) return;

    const measure = () => {
      const nextY: Record<string, number> = {};
      for (const node of visible) {
        const rowEl = rowRefs.current.get(node.id);
        if (rowEl) {
          nextY[node.id] = rowEl.offsetTop + DOT_CENTER_OFFSET_Y;
        }
      }
      const nextHeight = container.scrollHeight;
      setCoords((prev) => {
        if (
          prev.height === nextHeight &&
          Object.keys(prev.yById).length === Object.keys(nextY).length
        ) {
          let same = true;
          for (const key of Object.keys(nextY)) {
            if (prev.yById[key] !== nextY[key]) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return { height: nextHeight, yById: nextY };
      });
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    return () => ro.disconnect();
  }, [visible]);

  React.useEffect(() => {
    if (!lockLatest) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [visible, lockLatest]);

  const sortedEdges = React.useMemo(() => {
    if (!hoverRelated) return graph.edges;
    const dimmed: FlowEdge[] = [];
    const active: FlowEdge[] = [];
    for (const e of graph.edges) {
      if (hoverRelated.has(e.parentId) && hoverRelated.has(e.childId)) {
        active.push(e);
      } else {
        dimmed.push(e);
      }
    }
    return [...dimmed, ...active];
  }, [graph.edges, hoverRelated]);

  const capsuleTitle = `${capsule.badge} · ${capsule.detail}`;

  return (
    <div className="constella-chat__flow-root" data-slot="flow-panel">
      <div className="constella-chat__flow-toolbar">
        <div className="constella-chat__flow-title">
          <GitBranch size={14} aria-hidden="true" />
          <span>{title}</span>
        </div>
        <div className="constella-chat__flow-controls">
          <div className="constella-chat__seg" role="tablist" aria-label="视图">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "main"}
              className="constella-chat__seg-btn"
              data-active={mode === "main" ? "true" : "false"}
              onClick={() => setMode("main")}
            >
              主线
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "all"}
              className="constella-chat__seg-btn"
              data-active={mode === "all" ? "true" : "false"}
              onClick={() => setMode("all")}
            >
              全部
            </button>
          </div>
          <button
            type="button"
            className="constella-chat__icon-btn"
            data-active={lockLatest ? "true" : "false"}
            aria-label={lockLatest ? "取消锁定最新" : "锁定最新"}
            title={lockLatest ? "已锁定最新" : "锁定最新"}
            onClick={() => setLock(!lockLatest)}
          >
            {lockLatest ? <Lock size={14} /> : <Unlock size={14} />}
          </button>
          {onClose ? (
            <button
              type="button"
              className="constella-chat__icon-btn"
              aria-label="关闭流程图"
              title="关闭"
              onClick={onClose}
            >
              <X size={15} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="constella-chat__status-wrap">
        {capsule.targetMessageId ? (
          <button
            type="button"
            className="constella-chat__status-pill constella-chat__status-pill--clickable"
            data-severity={capsule.severity}
            title={capsuleTitle}
            onClick={() => {
              if (capsule.targetMessageId) {
                onOpenMessage(capsule.targetMessageId);
              }
            }}
          >
            <span className="constella-chat__status-icon">
              <CapsuleIcon severity={capsule.severity} />
            </span>
            <span className="constella-chat__status-badge">{capsule.badge}</span>
            <span className="constella-chat__status-detail">
              {capsule.detail}
            </span>
          </button>
        ) : (
          <div
            className="constella-chat__status-pill"
            data-severity={capsule.severity}
            title={capsuleTitle}
          >
            <span className="constella-chat__status-icon">
              <CapsuleIcon severity={capsule.severity} />
            </span>
            <span className="constella-chat__status-badge">{capsule.badge}</span>
            <span className="constella-chat__status-detail">
              {capsule.detail}
            </span>
          </div>
        )}
      </div>

      <div
        className="constella-chat__scroll constella-chat__flow-scroll"
        ref={scrollRef}
      >
        {visible.length === 0 ? (
          <div className="constella-chat__empty constella-chat__empty--full">
            <div className="constella-chat__empty-icon" aria-hidden="true">
              <GitBranch size={20} />
            </div>
            <div className="constella-chat__empty-title">暂无流程节点</div>
            <div className="constella-chat__empty-sub">
              群聊产生消息后，这里会按回复关系绘制进展
            </div>
          </div>
        ) : (
          <div className="constella-chat__flow-list" ref={listContainerRef}>
            {coords.height > 0 ? (
              <svg
                className="constella-chat__flow-svg"
                width={graph.railWidth + 8}
                height={coords.height}
                aria-hidden="true"
              >
                {visible.map((node) => {
                  const y = coords.yById[node.id];
                  if (y === undefined) return null;
                  const lane = graph.laneById.get(node.id) ?? 0;
                  const x = graph.laneX(lane);
                  const isFocused = activeHoverId === node.id;
                  const isRelated =
                    hoverRelated !== null && hoverRelated.has(node.id);
                  const isDimmed =
                    hoverRelated !== null && !hoverRelated.has(node.id);
                  return (
                    <line
                      key={`lead-${node.id}`}
                      className="constella-chat__flow-leader"
                      x1={x + 5}
                      y1={y}
                      x2={graph.railWidth + 6}
                      y2={y}
                      data-focused={isFocused ? "true" : "false"}
                      data-related={isRelated ? "true" : "false"}
                      data-dimmed={isDimmed ? "true" : "false"}
                    />
                  );
                })}
                {sortedEdges.map((edge) => {
                  const y1 = coords.yById[edge.parentId];
                  const y2 = coords.yById[edge.childId];
                  if (y1 === undefined || y2 === undefined) return null;
                  const x1 = graph.laneX(edge.fromLane);
                  const x2 = graph.laneX(edge.toLane);
                  const isRelated =
                    hoverRelated !== null &&
                    hoverRelated.has(edge.parentId) &&
                    hoverRelated.has(edge.childId);
                  const isDimmed = hoverRelated !== null && !isRelated;
                  return (
                    <path
                      key={edge.id}
                      className="constella-chat__flow-edge"
                      d={edgePath(x1, y1, x2, y2)}
                      data-related={isRelated ? "true" : "false"}
                      data-dimmed={isDimmed ? "true" : "false"}
                    />
                  );
                })}
              </svg>
            ) : null}

            {visible.map((node) => {
              const actor = memberById(members, node.actor);
              const kind = actor?.kind ?? "other";
              const cleaned = cleanNodeText(node, members);
              const empty = !cleaned || cleaned === "暂无摘要";
              const label = empty ? "暂无摘要" : cleaned;
              const stateMeta = STATE_META[node.state];
              const msgId = node.messageId ?? node.id;
              const isFocused = activeHoverId === node.id;
              const dimmed =
                hoverRelated !== null && !hoverRelated.has(node.id);
              const related =
                hoverRelated !== null && hoverRelated.has(node.id);
              const parentVisible =
                node.parentId !== undefined &&
                graph.laneById.has(node.parentId);
              const lane = graph.laneById.get(node.id) ?? 0;
              const dotLeft = graph.laneX(lane);

              const targetText =
                node.targets.length > 0
                  ? node.targets
                      .map((id) => memberById(members, id)?.name ?? id)
                      .join("、")
                  : "全员";

              return (
                <div
                  key={node.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(node.id, el);
                    else rowRefs.current.delete(node.id);
                  }}
                  className="constella-chat__flow-node"
                  style={{
                    gridTemplateColumns: `${graph.railWidth}px minmax(0, 1fr)`,
                  }}
                  data-dimmed={dimmed ? "true" : "false"}
                  data-related={related ? "true" : "false"}
                  data-focused={isFocused ? "true" : "false"}
                  data-has-parent={parentVisible ? "true" : "false"}
                  onMouseEnter={() => setHoverId(node.id)}
                  onMouseLeave={() =>
                    setHoverId((cur) => (cur === node.id ? null : cur))
                  }
                >
                  <div className="constella-chat__flow-rail">
                    <span
                      className="constella-chat__flow-dot"
                      data-state={node.state}
                      data-focused={isFocused ? "true" : "false"}
                      style={{
                        left: `${dotLeft}px`,
                        background: kindAccentVar(kind),
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="constella-chat__flow-card"
                    data-state={node.state}
                    style={{ borderLeftColor: kindAccentVar(kind) }}
                    onClick={() => onOpenMessage(msgId)}
                    onFocus={() => setHoverId(node.id)}
                    onBlur={() =>
                      setHoverId((cur) => (cur === node.id ? null : cur))
                    }
                  >
                    <div className="constella-chat__flow-head">
                      <span className="constella-chat__flow-route">
                        <span
                          className={`constella-chat__flow-actor ${kindColorClass(kind)}`}
                        >
                          {actor?.name ?? node.actor}
                        </span>
                        <span
                          className="constella-chat__flow-arrow"
                          aria-hidden="true"
                        >
                          →
                        </span>
                        <span className="constella-chat__flow-targets">
                          {targetText}
                        </span>
                      </span>
                      <span className="constella-chat__flow-time">
                        {formatClock(node.at)}
                      </span>
                    </div>
                    <div
                      className="constella-chat__flow-text"
                      data-empty={empty ? "true" : "false"}
                    >
                      {label}
                    </div>
                    {stateMeta ? (
                      <div className="constella-chat__flow-footer">
                        <span
                          className="constella-chat__flow-badge"
                          data-state={node.state}
                        >
                          {stateMeta.icon}
                          <span>{stateMeta.label}</span>
                        </span>
                      </div>
                    ) : null}
                  </button>
                </div>
              );
            })}

            {mode === "main" && hiddenAckCount > 0 ? (
              <button
                type="button"
                className="constella-chat__flow-folded"
                onClick={() => setMode("all")}
              >
                已折叠 {hiddenAckCount} 条简短回执 · 查看全部
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
