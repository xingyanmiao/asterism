import * as React from "react";
import {
  ChatIcon,
  ExtensionsIcon,
  HudIcon,
  PluginsIcon,
  SettingsIcon,
} from "./RailIcons";
import "./icon-rail.css";

export interface IconRailItem {
  /** 唯一标识，如 "hud" | "chat" | "extensions" | "settings" */
  readonly id: string;
  /** 悬停文字提示与无障碍名称 */
  readonly label: string;
  /** 图标节点（推荐 20px currentColor 线条图标） */
  readonly icon: React.ReactNode;
  /** 固定位置：未传时 id === "settings" 或 "profile" 自动落到底部，其余在顶部主导航区 */
  readonly placement?: "top" | "bottom";
  /** 按钮样式：默认方形图标按钮；"avatar" 渲染为底部圆形头像按钮 */
  readonly kind?: "icon" | "avatar";
  /** 可选未读角标数字（> 0 时右上角展示红点数字） */
  readonly badge?: number;
  /** 可选快捷键提示，显示在悬停文字右侧，如 "⌘2" */
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

export interface IconRailProps {
  items: readonly IconRailItem[];
  activeId: string;
  onSelect: (id: string) => void;
  /** 可选顶部插槽（例如 macOS 红绿灯避让区或星汇小星标） */
  topSlot?: React.ReactNode;
  /** 顶部额外留白（px），适配 macOS overlay 标题栏红绿灯安全区 */
  topInset?: number;
  /** 强制启用深色 token（不依赖宿主祖先 .dark） */
  dark?: boolean;
  className?: string;
  ariaLabel?: string;
}

/** 快捷生成星汇默认图标栏数据（群聊 / 成员 / 用量 / 插件 + 底部设置与可选个人中心头像） */
export function createDefaultRailItems(options?: {
  chatUnread?: number;
  profileAvatar?: React.ReactNode;
}): IconRailItem[] {
  const unread = options?.chatUnread;
  return [
    {
      id: "chat",
      label: "群聊",
      icon: <ChatIcon size={20} />,
      placement: "top",
      shortcut: "⌘1",
      ...(unread !== undefined && unread > 0 ? { badge: unread } : {}),
    },
    {
      id: "extensions",
      label: "成员",
      icon: <ExtensionsIcon size={20} />,
      placement: "top",
      shortcut: "⌘2",
    },
    {
      id: "hud",
      label: "用量",
      icon: <HudIcon size={20} />,
      placement: "top",
      shortcut: "⌘3",
    },
    {
      id: "plugins",
      label: "插件",
      icon: <PluginsIcon size={20} />,
      placement: "top",
      shortcut: "⌘4",
    },
    {
      id: "settings",
      label: "设置",
      icon: <SettingsIcon size={20} />,
      placement: "bottom",
      shortcut: "⌘,",
    },
    ...(options?.profileAvatar !== undefined
      ? [
          {
            id: "profile",
            label: "个人中心",
            icon: options.profileAvatar,
            placement: "bottom" as const,
            kind: "avatar" as const,
          },
        ]
      : []),
  ];
}

function isBottomItem(item: IconRailItem): boolean {
  if (item.placement === "bottom") return true;
  if (item.placement === "top") return false;
  return item.id === "settings" || item.id === "profile";
}

export function IconRail({
  items,
  activeId,
  onSelect,
  topSlot,
  topInset,
  dark = false,
  className,
  ariaLabel = "主导航",
}: IconRailProps) {
  const topItems = React.useMemo(
    () => items.filter((item) => !isBottomItem(item)),
    [items],
  );
  const bottomItems = React.useMemo(
    () => items.filter((item) => isBottomItem(item)),
    [items],
  );

  const rootClass = [
    "constella-rail",
    dark ? "constella-rail--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const renderItem = (item: IconRailItem) => {
    const active = item.id === activeId;
    const isAvatar = item.kind === "avatar";
    const badgeCount =
      typeof item.badge === "number" && item.badge > 0 ? item.badge : 0;

    return (
      <div
        key={item.id}
        className="constella-rail__item-wrap"
        data-active={active ? "true" : "false"}
      >
        <button
          type="button"
          className={
            isAvatar
              ? "constella-rail__btn constella-rail__btn--avatar"
              : "constella-rail__btn"
          }
          data-active={active ? "true" : "false"}
          aria-label={item.label}
          aria-current={active ? "page" : undefined}
          disabled={Boolean(item.disabled)}
          onClick={() => onSelect(item.id)}
        >
          <svg
            className="constella-rail__crayon-ring"
            viewBox="0 0 46 46"
            aria-hidden="true"
            focusable="false"
          >
            <path
              pathLength={100}
              d="M23 4.2 C35 3.6, 42.6 11.4, 42.2 23.4 C41.8 35.2, 34 42.5, 22.4 42 C10.8 41.5, 3.8 34.4, 4.2 22.6 C4.6 11.2, 12.2 4.6, 25 4.4"
            />
          </svg>
          <span
            className={
              isAvatar ? "constella-rail__avatar" : "constella-rail__icon"
            }
            aria-hidden="true"
          >
            {item.icon}
          </span>
          {!isAvatar ? (
            <svg
              className="constella-rail__crayon-underline"
              viewBox="0 0 36 8"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <path pathLength={100} d="M2 5.2 Q 11 2.4, 18 4.6 T 34 4.2" />
            </svg>
          ) : null}
          {badgeCount > 0 ? (
            <span
              className="constella-rail__badge"
              aria-label={`${badgeCount} 条未读`}
            >
              {badgeCount > 99 ? "99+" : badgeCount}
            </span>
          ) : null}
        </button>

        <span className="constella-rail__tooltip" role="tooltip">
          <span>{item.label}</span>
          {item.shortcut ? (
            <span className="constella-rail__tooltip-key">{item.shortcut}</span>
          ) : null}
        </span>
      </div>
    );
  };

  return (
    <nav
      className={rootClass}
      aria-label={ariaLabel}
      data-slot="icon-rail"
      style={
        topInset !== undefined && topInset > 0
          ? { paddingTop: `${topInset}px` }
          : undefined
      }
    >
      {topSlot ? (
        <div className="constella-rail__top-slot">{topSlot}</div>
      ) : null}

      <div className="constella-rail__group">{topItems.map(renderItem)}</div>

      <div className="constella-rail__spacer" aria-hidden="true" />

      {bottomItems.length > 0 ? (
        <>
          <div className="constella-rail__divider" role="separator" />
          <div className="constella-rail__group">
            {bottomItems.map(renderItem)}
          </div>
        </>
      ) : null}
    </nav>
  );
}
