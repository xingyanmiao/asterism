const imageExtensions = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "avif",
  "heic",
  "heif",
  "tif",
  "tiff",
  "ico",
  "svg",
]);

export const MAX_ATTACHMENTS = 10;
export const NO_GROUP_FOLDER = "这个旧群还没有群文件夹，暂不支持发附件。";
const forbidden = /[\\⟦⟧\p{Cc}\u2028\u2029]/u;
const marker = /^⟦附件：([^⟧]+)⟧$/u;
const utf8 = new TextEncoder();

export function isImage(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && imageExtensions.has(name.slice(dot + 1).toLowerCase());
}

export function safeAttachmentName(name: string): string {
  const clean = name
    .trim()
    .replace(/[\/\\⟦⟧\p{Cc}\u2028\u2029]/gu, "")
    .replace(/^\.+/u, "")
    .replace(/\.{2,}/gu, ".")
    .trim();
  const dot = clean.lastIndexOf(".");
  const extension =
    dot > 0 && utf8.encode(clean.slice(dot)).length <= 20
      ? clean.slice(dot)
      : "";
  let stem = "";
  const limit = 180 - utf8.encode(extension).length;
  let bytes = 0;
  for (const character of clean.slice(0, clean.length - extension.length)) {
    bytes += utf8.encode(character).length;
    if (bytes > limit) break;
    stem += character;
  }
  const result = stem.trimEnd().replace(/\.+$/u, "") + extension;
  return result && !result.startsWith(".") ? result : "附件";
}

export function attachmentPath(line: string): string | undefined {
  const path = marker.exec(line)?.[1];
  if (!path || forbidden.test(path) || utf8.encode(path).length >= 1024)
    return undefined;
  const parts = path.split("/");
  return parts.every(
    (part) =>
      part && part !== "." && part !== ".." && utf8.encode(part).length <= 255,
  )
    ? path
    : undefined;
}

export type MessagePart = { text: string } | { path: string; original: string };

export function parseAttachments(body: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let text: string[] = [];
  for (const line of body.split(/\r?\n/u)) {
    const path = attachmentPath(line);
    if (!path) {
      text.push(line);
      continue;
    }
    if (text.length) parts.push({ text: text.join("\n") });
    text = [];
    parts.push({ path, original: line });
  }
  if (text.length) parts.push({ text: text.join("\n") });
  return parts;
}

export function attachmentLimit(name: string): number {
  return isImage(name) ? 20 : 50;
}

export function formatAttachmentSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
