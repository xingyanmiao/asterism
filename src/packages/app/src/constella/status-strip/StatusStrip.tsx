import * as React from "react";
import {
  ProgressRing,
  clampPercent,
  type ProgressRingStatus,
} from "../overview";
import type { AgentProgress } from "../overview/types";
import { displayNameForId } from "../../chat/members";
import { RECIPIENT_DRAG_TYPE } from "../../chat/recipients";
import "./status-strip.css";

export interface StatusStripHandle {
  /** 获取指定成员图标槽位的 DOM 节点（供后续“完成小点飞向主管”动画定位） */
  getIconElement(memberId: string): HTMLElement | null;
  /** 获取指定成员图标槽位在视口中的矩形位置 */
  getIconRect(memberId: string): DOMRect | null;
  /** 获取主管成员图标槽位（若有多个取首个 isSupervisor） */
  getSupervisorElement(): HTMLElement | null;
  /** 获取所有已挂载成员图标槽位的映射 */
  getAllIconElements(): ReadonlyMap<string, HTMLElement>;
}

export interface StatusStripProps {
  members: readonly AgentProgress[];
  /** 由外部传入的图标渲染函数（未来接入官方 HUD 会动的小机器人） */
  renderIcon: (member: AgentProgress, index: number) => React.ReactNode;
  /** 点击某个成员图标（可选） */
  onAddressMember?: (memberId: string) => void;
  onDragMember?: (memberId: string | null) => void;
  onSelectMember?: (memberId: string) => void;
  /** 受控展开某成员卡片（传 string 时强制展开该成员；传 null 时不强制） */
  expandedMemberId?: string | null;
  /** 非受控初始展开成员（悬停其他成员后随交互切换） */
  defaultExpandedMemberId?: string | null;
  /** 图标 DOM ref 回调，方便父级记录每个图标及主管位置 */
  onIconRefChange?: (memberId: string, el: HTMLElement | null) => void;
  /** 状态变为 done 且未展开时，自动弹出卡片的停留时长（ms），默认 2500 */
  donePopDurationMs?: number;
  /** 强制深色主题 */
  dark?: boolean;
  className?: string;
}

interface ConfettiPiece {
  id: number;
  dx: number;
  dy: number;
  rot: number;
  delay: number;
  color: string;
  shape: "dot" | "pill" | "rect";
}

// 9 颗轻量小纸屑，向上轻柔散开后淡出（0.8s，克制不惹眼）
const CONFETTI_PIECES: readonly ConfettiPiece[] = [
  {
    id: 0,
    dx: -22,
    dy: -28,
    rot: -48,
    delay: 0,
    color: "#4f5bd5",
    shape: "pill",
  },
  {
    id: 1,
    dx: -13,
    dy: -36,
    rot: 35,
    delay: 20,
    color: "#16a34a",
    shape: "dot",
  },
  {
    id: 2,
    dx: -4,
    dy: -40,
    rot: -22,
    delay: 40,
    color: "#f59e0b",
    shape: "rect",
  },
  {
    id: 3,
    dx: 6,
    dy: -38,
    rot: 54,
    delay: 10,
    color: "#0ea5e9",
    shape: "pill",
  },
  {
    id: 4,
    dx: 15,
    dy: -33,
    rot: -40,
    delay: 30,
    color: "#ec4899",
    shape: "dot",
  },
  {
    id: 5,
    dx: 23,
    dy: -26,
    rot: 62,
    delay: 15,
    color: "#8b5cf6",
    shape: "rect",
  },
  {
    id: 6,
    dx: -18,
    dy: -19,
    rot: -70,
    delay: 45,
    color: "#14b8a6",
    shape: "dot",
  },
  {
    id: 7,
    dx: 19,
    dy: -18,
    rot: 45,
    delay: 35,
    color: "#4ade80",
    shape: "pill",
  },
  { id: 8, dx: 1, dy: -30, rot: 18, delay: 50, color: "#8192ff", shape: "dot" },
];

const CONFETTI_DURATION_MS = 820;

function memberAccentVar(kind: AgentProgress["kind"]): string {
  switch (kind) {
    case "claude":
      return "var(--ss-claude)";
    case "codex":
      return "var(--ss-codex)";
    case "gemini":
      return "var(--ss-gemini)";
    case "cursor":
      return "var(--ss-cursor)";
    case "opencode":
      return "var(--ss-opencode)";
    default:
      return "var(--ss-other)";
  }
}

function statusToRing(status: AgentProgress["status"]): ProgressRingStatus {
  switch (status) {
    case "working":
      return "working";
    case "done":
      return "done";
    case "error":
      return "error";
    default:
      return "idle";
  }
}

function statusBadgeLabel(status: AgentProgress["status"]): string {
  switch (status) {
    case "working":
      return "进行中";
    case "done":
      return "已完成";
    case "partial":
      return "部分完成";
    case "error":
      return "出错";
    default:
      return "空闲";
  }
}

export const StatusStrip = React.forwardRef<
  StatusStripHandle,
  StatusStripProps
>(function StatusStrip(
  {
    members,
    renderIcon,
    onSelectMember,
    onAddressMember,
    onDragMember,
    expandedMemberId,
    defaultExpandedMemberId = null,
    onIconRefChange,
    donePopDurationMs = 2500,
    dark = false,
    className,
  },
  ref,
) {
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const [pinnedId, setPinnedId] = React.useState<string | null>(
    defaultExpandedMemberId,
  );
  const [autoExpandedIds, setAutoExpandedIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [confettiTickById, setConfettiTickById] = React.useState<
    Record<string, number>
  >({});

  const iconElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const prevStatusRef = React.useRef<Map<string, AgentProgress["status"]>>(
    new Map(),
  );
  const autoPopTimersRef = React.useRef<Map<string, number>>(new Map());
  const confettiTimersRef = React.useRef<Map<string, number>>(new Map());
  const membersRef = React.useRef(members);
  membersRef.current = members;

  // 供后续“圆环收成小点飞向主管”动画精确读取图标与主管坐标
  React.useImperativeHandle(
    ref,
    () => ({
      getIconElement(memberId: string) {
        return iconElementsRef.current.get(memberId) ?? null;
      },
      getIconRect(memberId: string) {
        const el = iconElementsRef.current.get(memberId);
        return el ? el.getBoundingClientRect() : null;
      },
      getSupervisorElement() {
        const sup = membersRef.current.find((m) => m.isSupervisor);
        return sup ? (iconElementsRef.current.get(sup.memberId) ?? null) : null;
      },
      getAllIconElements() {
        return iconElementsRef.current;
      },
    }),
    [],
  );

  const setIconSlotRef = React.useCallback(
    (memberId: string, el: HTMLElement | null) => {
      if (el) {
        iconElementsRef.current.set(memberId, el);
      } else {
        iconElementsRef.current.delete(memberId);
      }
      onIconRefChange?.(memberId, el);
    },
    [onIconRefChange],
  );

  // 检测 status 变成 done：无论是否展开都喷一小撮彩带；未展开时自动弹出卡片约 2.5 秒
  React.useEffect(() => {
    const prevMap = prevStatusRef.current;

    for (const m of members) {
      const prev = prevMap.get(m.memberId);
      if (prev !== undefined && prev !== "done" && m.status === "done") {
        // 1. 触发彩带（0.8 秒后清理）
        setConfettiTickById((curr) => ({
          ...curr,
          [m.memberId]: (curr[m.memberId] ?? 0) + 1,
        }));
        const oldConfettiTimer = confettiTimersRef.current.get(m.memberId);
        if (oldConfettiTimer !== undefined) {
          window.clearTimeout(oldConfettiTimer);
        }
        const cTimer = window.setTimeout(() => {
          setConfettiTickById((curr) => {
            if (!(m.memberId in curr)) return curr;
            const next = { ...curr };
            delete next[m.memberId];
            return next;
          });
          confettiTimersRef.current.delete(m.memberId);
        }, CONFETTI_DURATION_MS);
        confettiTimersRef.current.set(m.memberId, cTimer);

        // 2. 若当前没有展开，自动弹出卡片约 2.5 秒再收回
        const alreadyExpanded =
          expandedMemberId === m.memberId ||
          hoveredId === m.memberId ||
          focusedId === m.memberId ||
          pinnedId === m.memberId;

        if (!alreadyExpanded) {
          setAutoExpandedIds((curr) => {
            const next = new Set(curr);
            next.add(m.memberId);
            return next;
          });
          const oldPopTimer = autoPopTimersRef.current.get(m.memberId);
          if (oldPopTimer !== undefined) {
            window.clearTimeout(oldPopTimer);
          }
          const pTimer = window.setTimeout(() => {
            setAutoExpandedIds((curr) => {
              if (!curr.has(m.memberId)) return curr;
              const next = new Set(curr);
              next.delete(m.memberId);
              return next;
            });
            autoPopTimersRef.current.delete(m.memberId);
          }, donePopDurationMs);
          autoPopTimersRef.current.set(m.memberId, pTimer);
        }
      }
      prevMap.set(m.memberId, m.status);
    }

    // 清理已移出列表的旧记录
    const alive = new Set(members.map((m) => m.memberId));
    for (const id of [...prevMap.keys()]) {
      if (!alive.has(id)) prevMap.delete(id);
    }
  }, [
    members,
    expandedMemberId,
    hoveredId,
    focusedId,
    pinnedId,
    donePopDurationMs,
  ]);

  React.useEffect(() => {
    const popTimers = autoPopTimersRef.current;
    const confTimers = confettiTimersRef.current;
    return () => {
      for (const t of popTimers.values()) window.clearTimeout(t);
      for (const t of confTimers.values()) window.clearTimeout(t);
    };
  }, []);

  const activeStats = React.useMemo(() => {
    let working = 0;
    let done = 0;
    let error = 0;
    let partial = 0;
    for (const m of members) {
      if (m.status === "working") working += 1;
      else if (m.status === "done") done += 1;
      else if (m.status === "error") error += 1;
      else if (m.status === "partial") partial += 1;
    }
    return { working, done, error, partial };
  }, [members]);

  const rootClass = [
    "constella-ss",
    dark ? "constella-ss--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const summaryParts: string[] = [];
  if (activeStats.working > 0)
    summaryParts.push(`${activeStats.working} 位进行中`);
  if (activeStats.done > 0) summaryParts.push(`${activeStats.done} 位已完成`);
  if (activeStats.partial > 0)
    summaryParts.push(`${activeStats.partial} 位部分完成`);
  if (activeStats.error > 0) summaryParts.push(`${activeStats.error} 位出错`);
  const summaryText =
    summaryParts.length > 0 ? summaryParts.join(" · ") : "全员空闲";

  return (
    <div
      className={rootClass}
      data-slot="status-strip"
      role="region"
      aria-label="成员状态栏"
    >
      <div className="constella-ss__items">
        {members.map((member, index) => {
          const displayName = displayNameForId(member.memberId, member.name);
          const accent = memberAccentVar(member.kind);
          const ringStatus = statusToRing(member.status);
          const pct =
            member.status === "done"
              ? 100
              : Math.round(clampPercent(member.percent));
          const hasRingOnIcon = member.status !== "idle";

          const isInteractiveHover =
            (hoveredId ?? focusedId) === member.memberId;
          // 若用户悬停了另一个成员，暂时让位于当前悬停项，确保每次只展开单个卡片
          const otherHovered =
            hoveredId !== null && hoveredId !== member.memberId;
          const isControlledOpen = expandedMemberId === member.memberId;
          const isPinnedOpen =
            expandedMemberId === undefined &&
            !otherHovered &&
            pinnedId === member.memberId;
          const isAutoOpen =
            !otherHovered && autoExpandedIds.has(member.memberId);

          const isExpanded =
            isControlledOpen ||
            isInteractiveHover ||
            isPinnedOpen ||
            isAutoOpen;

          const confettiTick = confettiTickById[member.memberId];
          const cardAlign =
            index === 0 ? "left" : index === 1 ? "left-shift" : "center";

          const hasSteps =
            typeof member.stepsDone === "number" &&
            typeof member.stepsTotal === "number" &&
            member.stepsTotal > 0;

          return (
            <div
              key={member.memberId}
              className="constella-ss__item"
              data-status={member.status}
              data-expanded={isExpanded ? "true" : "false"}
              data-supervisor={member.isSupervisor ? "true" : "false"}
              style={{ "--ss-accent": accent } as React.CSSProperties}
              onFocus={() => setFocusedId(member.memberId)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  setFocusedId((cur) => (cur === member.memberId ? null : cur));
                  setPinnedId((cur) => (cur === member.memberId ? null : cur));
                }
              }}
              onMouseEnter={() => {
                setHoveredId(member.memberId);
                if (pinnedId !== null && pinnedId !== member.memberId) {
                  setPinnedId(null);
                }
              }}
              onMouseLeave={() => {
                setHoveredId((cur) => (cur === member.memberId ? null : cur));
              }}
            >
              {/* 图标槽位：暴露 DOM ref 给未来飞行动画 */}
              <button
                ref={(el) => setIconSlotRef(member.memberId, el)}
                type="button"
                className="constella-ss__btn"
                data-member-id={member.memberId}
                data-status={member.status}
                data-supervisor={member.isSupervisor ? "true" : "false"}
                aria-label={`${displayName}${
                  member.isSupervisor ? "（主管）" : ""
                }，${statusBadgeLabel(member.status)}${
                  member.taskTitle ? `：${member.taskTitle}` : ""
                }`}
                draggable={Boolean(onDragMember)}
                aria-expanded={onAddressMember ? isExpanded : undefined}
                onDragStart={(event) => {
                  if (!onDragMember) return;
                  event.dataTransfer.setData(
                    RECIPIENT_DRAG_TYPE,
                    member.memberId,
                  );
                  event.dataTransfer.effectAllowed = "copy";
                  onDragMember(member.memberId);
                }}
                onDragEnd={() => onDragMember?.(null)}
                onClick={() => {
                  if (onAddressMember) setPinnedId(member.memberId);
                  onSelectMember?.(member.memberId);
                }}
              >
                {member.status === "idle" ? (
                  <span className="constella-ss__idle-tag" aria-hidden="true">
                    闲
                  </span>
                ) : null}

                <span className="constella-ss__avatar-frame">
                  {hasRingOnIcon ? (
                    <ProgressRing
                      className="constella-ss__mini-ring"
                      percent={pct}
                      status={ringStatus}
                      size={34}
                      strokeWidth={2.2}
                      accentColor={accent}
                      centerContent={null}
                    />
                  ) : null}
                  <span className="constella-ss__icon-inner">
                    {renderIcon(member, index)}
                  </span>
                </span>

                {/* 完成后喷一小撮彩带（0.8s，不惹眼） */}
                {confettiTick !== undefined ? (
                  <span
                    key={confettiTick}
                    className="constella-ss__confetti"
                    aria-hidden="true"
                  >
                    {CONFETTI_PIECES.map((p) => (
                      <span
                        key={p.id}
                        className="constella-ss__confetti-bit"
                        data-shape={p.shape}
                        style={
                          {
                            "--cf-dx": `${p.dx}px`,
                            "--cf-dy": `${p.dy}px`,
                            "--cf-rot": `${p.rot}deg`,
                            "--cf-delay": `${p.delay}ms`,
                            "--cf-color": p.color,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                  </span>
                ) : null}
              </button>

              <span
                className="constella-ss__hover-name"
                data-visible={
                  isInteractiveHover || isPinnedOpen ? "true" : "false"
                }
                aria-hidden="true"
              >
                {displayName}
              </span>

              {/* 仅在当前图标上方弹出的独立卡片 */}
              <div
                className="constella-ss__card"
                role={onAddressMember ? "group" : "tooltip"}
                aria-label={
                  onAddressMember ? `${displayName} 的成员卡片` : undefined
                }
                data-visible={isExpanded ? "true" : "false"}
                data-align={cardAlign}
                data-status={member.status}
              >
                <div className="constella-ss__card-head">
                  <span className="constella-ss__card-name-group">
                    <span className="constella-ss__card-name">
                      {displayName}
                    </span>
                    {member.isSupervisor ? (
                      <span className="constella-ss__supervisor-tag">主管</span>
                    ) : null}
                  </span>
                  <span
                    className="constella-ss__card-status"
                    data-status={member.status}
                  >
                    {statusBadgeLabel(member.status)}
                  </span>
                </div>

                <div className="constella-ss__card-body">
                  {hasRingOnIcon && (
                    <ProgressRing
                      percent={pct}
                      status={ringStatus}
                      size={44}
                      strokeWidth={3.6}
                      accentColor={accent}
                      showCenterValue
                    />
                  )}

                  <div className="constella-ss__card-info">
                    <div className="constella-ss__card-eyebrow">当前任务：</div>
                    <div
                      className="constella-ss__card-title"
                      data-empty={!member.taskTitle ? "true" : "false"}
                      title={member.taskTitle ?? "无"}
                    >
                      {member.taskTitle ?? "无"}
                    </div>
                    <div className="constella-ss__card-meta">
                      {member.status === "idle" ? (
                        <span>待命中</span>
                      ) : (
                        <>
                          <span>约 {pct}%</span>
                          {hasSteps ? (
                            <>
                              <span
                                className="constella-ss__meta-sep"
                                aria-hidden="true"
                              >
                                ·
                              </span>
                              <span>
                                步骤 {member.stepNumber ?? member.stepsDone}/
                                {member.stepsTotal}
                                {member.stepLabel
                                  ? `「${member.stepLabel}」`
                                  : ""}
                              </span>
                            </>
                          ) : null}
                        </>
                      )}
                    </div>
                    {member.error && (
                      <p className="constella-ss__card-error">{member.error}</p>
                    )}
                  </div>
                </div>

                {onAddressMember && isExpanded && (
                  <button
                    type="button"
                    className="constella-ss__address"
                    aria-label={`发给 ${displayName}`}
                    onClick={() => onAddressMember(member.memberId)}
                  >
                    发给 TA
                  </button>
                )}
                <span className="constella-ss__card-caret" aria-hidden="true" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="constella-ss__summary" aria-hidden="true">
        {summaryText}
      </div>
    </div>
  );
});
