import { PROFILE_LIMITS } from "./api";

export const AVATAR_SIZE = 256;
export const MAX_AVATAR_SOURCE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_NICKNAME = "星衍";

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const ALLOWED_AVATAR_EXTENSIONS = /\.(png|jpe?g|webp)$/i;

/** 按 Unicode 字符数计数，与 Rust 端 `.chars().count()` 对齐。 */
export function countChars(text: string): number {
  return Array.from(text).length;
}

/** 取昵称首个可见字符，作为默认头像占位。 */
export function nicknameInitial(nickname: string): string {
  const trimmed = nickname.trim();
  if (!trimmed) return "星";
  return Array.from(trimmed)[0] ?? "星";
}

/** 将 Tauri invoke 或前端异常转为可直接展示的文案。 */
export function formatErrorMessage(
  error: unknown,
  fallback = "操作未完成，请稍后重试。",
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

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("无法读取这张图片，请换一张试试。"));
    reader.onerror = () => reject(new Error("无法读取这张图片，请换一张试试。"));
    reader.readAsDataURL(file);
  });
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法读取这张图片，请换一张试试。"));
    img.src = url;
  });
}

/**
 * 校验图片类型与原图大小（≤ 10 MB），使用 canvas 居中裁为正方形并缩放到 256×256，
 * 返回不含 data: 前缀的 PNG base64 字符串。
 */
export async function prepareAvatarBase64(file: File): Promise<string> {
  const mimeAllowed = file.type
    ? ALLOWED_AVATAR_MIME_TYPES.has(file.type)
    : ALLOWED_AVATAR_EXTENSIONS.test(file.name);
  if (!mimeAllowed) {
    throw new Error("仅支持 PNG、JPEG 或 WebP 格式的图片。");
  }
  if (file.size > MAX_AVATAR_SOURCE_BYTES) {
    throw new Error("原图超过 10 MB，请选择小一点的图片。");
  }

  // Read as a data: URL. The app's CSP allows data: images but not blob: URLs.
  const sourceUrl = await readFileAsDataUrl(file);
  {
    const img = await loadImageFromUrl(sourceUrl);
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (width <= 0 || height <= 0) {
      throw new Error("图片尺寸无效，请换一张图片。");
    }

    const side = Math.min(width, height);
    const sx = Math.floor((width - side) / 2);
    const sy = Math.floor((height - side) / 2);

    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("当前环境不支持画布处理，无法裁剪头像。");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    const dataUrl = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    if (!dataUrl.startsWith(prefix)) {
      throw new Error("导出 PNG 头像失败，请重试。");
    }
    const base64 = dataUrl.slice(prefix.length);
    if (estimateBase64Bytes(base64) > PROFILE_LIMITS.avatarBytes) {
      throw new Error("裁剪后的 PNG 体积超过限制，请换一张细节更简洁的图片。");
    }
    return base64;
  }
}
