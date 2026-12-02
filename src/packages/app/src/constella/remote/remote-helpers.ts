import type { RemoteConnection, RemotePaired } from "./remote-api.ts";

export const UNSUPPORTED_MESSAGE = "这个版本还不支持";

export type RemoteConnectionColor = "gray" | "yellow" | "green" | "red";

export interface ConnectionDisplay {
  label: string;
  color: RemoteConnectionColor;
}

export interface PairingRemaining {
  remainingSec: number;
  text: string;
  expired: boolean;
}

const CONNECTION_MAP: Record<RemoteConnection, ConnectionDisplay> = {
  off: { label: "未连接", color: "gray" },
  connecting: { label: "连接中", color: "yellow" },
  connected: { label: "已连接", color: "green" },
  error: { label: "出错", color: "red" },
};

/** 将后端连接状态映射为展示文案与指示灯颜色。 */
export function connectionDisplay(
  connection: RemoteConnection,
): ConnectionDisplay {
  return CONNECTION_MAP[connection];
}

/** 已配对账号的显示名：有名字用名字，没有则取 openId 后 6 位。 */
export function formatPairedDisplayName(
  paired: Pick<RemotePaired, "openId" | "name">,
): string {
  const name = paired.name?.trim();
  if (name) return name;
  const openId = paired.openId.trim();
  if (openId.length <= 6) return openId;
  return openId.slice(-6);
}

/** 计算过期时间（ISO 字符串）距离现在的剩余秒数，过期或无效返回 0。 */
export function remainingSeconds(
  expiresAt: string,
  nowMs = Date.now(),
): number {
  const targetMs = Date.parse(expiresAt);
  if (Number.isNaN(targetMs) || !Number.isFinite(nowMs)) return 0;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

/** 将剩余秒数格式化为 mm:ss（负数或无效值归零为 00:00）。 */
export function formatCountdown(seconds: number): string {
  const safe =
    Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** 汇总配对码剩余秒数、mm:ss 文案与是否过期。 */
export function formatPairingRemaining(
  expiresAt: string,
  nowMs = Date.now(),
): PairingRemaining {
  const remainingSec = remainingSeconds(expiresAt, nowMs);
  return {
    remainingSec,
    text: formatCountdown(remainingSec),
    expired: remainingSec <= 0,
  };
}

/** 将 invoke 或前端异常转为可读文本。 */
export function formatRemoteError(
  error: unknown,
  fallback = "操作失败，请稍后重试。",
): string {
  if (typeof error === "string") {
    const trimmed = error.trim();
    return trimmed || fallback;
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    const msg = (error as { message: string }).message.trim();
    if (msg) return msg;
  }
  return fallback;
}

/** 判断异常是否表示当前后端版本尚未提供手机遥控命令。 */
export function isUnsupportedRemoteError(error: unknown): boolean {
  const text = formatRemoteError(error, "").toLowerCase();
  if (!text) return false;
  return (
    text.includes("not found") ||
    text.includes("unknown command") ||
    text.includes("unimplemented") ||
    text.includes("not implemented") ||
    text.includes("not supported") ||
    text.includes("不支持")
  );
}
