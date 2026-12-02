import { invoke } from "@tauri-apps/api/core";

export interface DraftAttachment {
  id: string;
  name: string;
  size: number;
  imageUrl?: string | null;
  source: { file: File } | { path: string };
  storedPath?: string;
}

export function droppedPreview(path: string) {
  return invoke<{ size: number; imageUrl: string | null; image: boolean }>(
    "constella_attachment_preview",
    { path },
  );
}

export async function storeAttachment(
  group: string,
  attachment: DraftAttachment,
) {
  const { source, name, storedPath } = attachment;
  if (storedPath) return storedPath;
  if ("path" in source)
    return invoke<string>("constella_attachment_copy", {
      group,
      path: source.path,
    });
  // Headers are ASCII, including escaped Unicode in the original filename.
  const encodedName = JSON.stringify(name).replace(
    /[^\x20-\x7e]/g,
    (value) => `\\u${value.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return invoke<string>(
    "constella_attachment_upload",
    await source.file.arrayBuffer(),
    {
      headers: { "x-constella-group": group, "x-constella-name": encodedName },
    },
  );
}

type AttachmentInspection =
  | { status: "file"; size: number; image: boolean; imageUrl: string | null }
  | { status: "missing" | "unsafe" };

export function inspectAttachment(
  group: string,
  path: string,
  image: boolean,
  full = false,
) {
  return invoke<AttachmentInspection>("constella_attachment_inspect", {
    group,
    path,
    image,
    full,
  });
}

export function revealAttachment(group: string, path: string) {
  return invoke<void>("constella_attachment_reveal", { group, path });
}
