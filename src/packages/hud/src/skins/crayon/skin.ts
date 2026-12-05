/**
 * HUD 皮肤（经典 / 蜡笔）类型定义、取值解析与蜡笔配色映射。
 * 纯函数实现，供 HUD 渲染层、设置页与 Node 单测共用。
 * 蜡笔皮肤严格只使用暖白画纸 + 蜡笔红 #d9412b、蜡笔绿 #3a9a4f、蜡笔黑 #1f1f1f，不用蓝和黄。
 */

import type { HUDSkin } from "@agent-hud/protocol";

export type { HUDSkin };
export const HUD_SKINS = ["classic", "crayon"] as const;
export const DEFAULT_HUD_SKIN: HUDSkin = "classic";

export type HUDMarkLevel = "normal" | "warning" | "critical" | "stale";
export type HUDQuotaLevel = "ok" | "warning" | "critical";

export const CRAYON_HUD = {
  paper: "#fffdf8",
  paperCard: "#f7f3ea",
  paperRed: "#fdf2f0",
  paperGreen: "#f1f8f2",
  black: "#1f1f1f",
  inkSoft: "#3d3934",
  muted: "#6c665d",
  red: "#d9412b",
  redDeep: "#b83220",
  green: "#3a9a4f",
  greenDeep: "#2c7c3e",
} as const;

/** 将任意配置值解析为合法 HUD 皮肤，非法或缺失值回退到 "classic"。 */
export function resolveHUDSkin(value: unknown): HUDSkin {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "crayon") return "crayon";
    if (normalized === "classic") return "classic";
  }
  return DEFAULT_HUD_SKIN;
}

/** 判断配置对象或皮肤字符串是否处于蜡笔皮肤。 */
export function isCrayonSkin(
  skinOrConfig: unknown | { skin?: unknown },
): boolean {
  if (
    skinOrConfig !== null &&
    typeof skinOrConfig === "object" &&
    "skin" in skinOrConfig
  ) {
    return (
      resolveHUDSkin((skinOrConfig as { skin?: unknown }).skin) === "crayon"
    );
  }
  return resolveHUDSkin(skinOrConfig) === "crayon";
}

/** 蜡笔皮肤下的状态色：normal -> 蜡笔绿，warning / critical -> 蜡笔红，stale -> 淡蜡笔黑。 */
export function crayonStatusColor(level: HUDMarkLevel): string {
  switch (level) {
    case "critical":
      return CRAYON_HUD.red;
    case "warning":
      return CRAYON_HUD.red;
    case "normal":
      return CRAYON_HUD.green;
    case "stale":
      return CRAYON_HUD.muted;
  }
}

/** 蜡笔皮肤下的文字状态色（更深一档，确保暖纸上高对比度、无滤镜清晰可读）。 */
export function crayonLevelText(level: HUDQuotaLevel): string {
  return level === "ok" ? CRAYON_HUD.greenDeep : CRAYON_HUD.redDeep;
}

/** 蜡笔皮肤下的进度条/圆环填充色（红 / 绿，不用黄和蓝）。 */
export function crayonLevelFill(level: HUDQuotaLevel): string {
  return level === "ok" ? CRAYON_HUD.green : CRAYON_HUD.red;
}

/** 将经典发光颜色列表映射为蜡笔晕染调色板（红 / 绿 / 黑），彻底过滤黄与蓝。 */
export function crayonGlowColors(colors: readonly string[]): string[] {
  return colors.map((raw) => {
    const c = raw.trim().toLowerCase();
    if (
      c === "#3ddc84" ||
      c === "#1f9d4c" ||
      c === "#30d158" ||
      c === CRAYON_HUD.green
    ) {
      return CRAYON_HUD.green;
    }
    if (
      c === "#ff453a" ||
      c === "#ff3b30" ||
      c === "#ffd23f" ||
      c === "#c08000" ||
      c === "#e9a16d" ||
      c === CRAYON_HUD.red
    ) {
      return CRAYON_HUD.red;
    }
    return CRAYON_HUD.black;
  });
}
