import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { File as FileIcon, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { droppedPreview, type DraftAttachment } from "./attachment-api";
import {
  attachmentLimit,
  formatAttachmentSize,
  isImage,
  MAX_ATTACHMENTS,
  safeAttachmentName,
} from "./attachments";

export function useComposerAttachments({
  form,
  attachments,
  change,
  editable,
  unavailable,
  onRecipientDrop,
}: {
  form: RefObject<HTMLFormElement | null>;
  attachments: DraftAttachment[];
  change: (next: DraftAttachment[]) => void;
  editable: boolean;
  unavailable?: string;
  onRecipientDrop: () => void;
}) {
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState(false);
  const live = useRef(true);
  const pending = useRef(false);
  const latest = useRef({
    attachments,
    change,
    editable,
    unavailable,
    onRecipientDrop,
  });
  latest.current = {
    attachments,
    change,
    editable,
    unavailable,
    onRecipientDrop,
  };

  function add(sources: ({ file: File } | { path: string })[]) {
    const current = latest.current;
    if (!current.editable || pending.current || !sources.length) return;
    if (current.unavailable) {
      setError(current.unavailable);
      return;
    }
    const available = MAX_ATTACHMENTS - current.attachments.length;
    setError(
      sources.length > available ? "一次最多添加 10 个附件。" : undefined,
    );
    if (!available) return;
    const selected = sources.slice(0, available);
    pending.current = true;
    setLoading(true);
    void (async () => {
      const next: DraftAttachment[] = [];
      const errors =
        sources.length > available ? ["一次最多添加 10 个附件。"] : [];
      for (const source of selected) {
        const rawName =
          "file" in source
            ? source.file.name || "截图.png"
            : source.path.split("/").at(-1) || "附件";
        const name = safeAttachmentName(rawName);
        try {
          const info =
            "file" in source
              ? {
                  size: source.file.size,
                  image: source.file.type.startsWith("image/"),
                }
              : await droppedPreview(source.path);
          const limit = info.image ? 20 : attachmentLimit(name);
          if (info.size > limit * 1024 * 1024) {
            errors.push(
              `${name}：${limit === 20 ? "图片" : "文件"}不能超过 ${limit} MB。`,
            );
            continue;
          }
          next.push({ id: crypto.randomUUID(), name, source, ...info });
        } catch (failure) {
          errors.push(
            typeof failure === "string" ? failure : `无法读取 ${name}。`,
          );
        }
      }
      if (live.current) {
        const draft = latest.current;
        if (draft.editable && !draft.unavailable) {
          draft.change(
            [...draft.attachments, ...next].slice(0, MAX_ATTACHMENTS),
          );
          setError(errors.join("\n") || undefined);
        }
        setLoading(false);
      }
      pending.current = false;
    })();
  }

  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    live.current = true;
    let current = true;
    const unlisten = isTauri()
      ? getCurrentWindow().onDragDropEvent(({ payload }) => {
          if (!current) return;
          if (payload.type === "leave") {
            setHover(false);
            return;
          }
          const bounds = form.current?.getBoundingClientRect();
          // Wry's macOS drag events carry Cocoa points, matching CSS pixels.
          const { x, y } = payload.position;
          const inside =
            bounds &&
            bounds.width > 0 &&
            x >= bounds.left &&
            x <= bounds.right &&
            y >= bounds.top &&
            y <= bounds.bottom;
          if (payload.type === "drop") {
            setHover(false);
            if (inside && payload.paths.length) {
              addRef.current(payload.paths.map((path) => ({ path })));
            } else if (inside) {
              // Wry can consume an in-webview drop before the DOM receives it.
              latest.current.onRecipientDrop();
            }
          } else {
            setHover(
              Boolean(
                inside &&
                latest.current.editable &&
                !latest.current.unavailable,
              ),
            );
          }
        })
      : undefined;
    return () => {
      current = false;
      live.current = false;
      void unlisten?.then((dispose) => dispose()).catch(() => {});
    };
  }, [form]);

  const addFiles = (files: ArrayLike<File>) =>
    add(Array.from(files, (file) => ({ file })));
  function addClipboard(clipboard: DataTransfer) {
    const { files, items } = clipboard;
    const pasted = files.length
      ? files
      : Array.from(items, (item) => item.getAsFile()).filter(
          (file) => file !== null,
        );
    if (!pasted.length) return false;
    addFiles(pasted);
    return true;
  }
  return { addFiles, addClipboard, error, hover, loading };
}

function DraftThumbnail({ attachment }: { attachment: DraftAttachment }) {
  const [src, setSrc] = useState<string | null>(attachment.imageUrl ?? null);
  const [failed, setFailed] = useState(false);
  const { source, name } = attachment;
  useEffect(() => {
    if (
      !("file" in source) ||
      !(isImage(name) || source.file.type.startsWith("image/"))
    )
      return;
    const reader = new FileReader();
    reader.onload = () => setSrc(String(reader.result));
    reader.readAsDataURL(source.file);
    return () => {
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [name, source]);
  return src && !failed ? (
    <img src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <FileIcon size={18} aria-hidden="true" />
  );
}

export function DraftAttachments({
  attachments,
  remove,
  disabled,
}: {
  attachments: DraftAttachment[];
  remove: (id: string) => void;
  disabled: boolean;
}) {
  if (!attachments.length) return null;
  return (
    <ul className="constella-chat__draft-attachments" aria-label="待发附件">
      {attachments.map((attachment) => (
        <li key={attachment.id} className="constella-chat__file-card">
          <DraftThumbnail attachment={attachment} />
          <span title={attachment.name}>{attachment.name}</span>
          <small>{formatAttachmentSize(attachment.size)}</small>
          <button
            type="button"
            className="constella-chat__attachment-control"
            disabled={disabled}
            aria-label={`移除 ${attachment.name}`}
            onClick={() => remove(attachment.id)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function AttachmentPicker({
  addFiles,
  disabled,
  unavailable,
  count,
}: {
  addFiles: (files: FileList) => void;
  disabled: boolean;
  unavailable?: string;
  count: number;
}) {
  const full = count >= MAX_ATTACHMENTS;
  const reason = unavailable ?? (full ? "一次最多添加 10 个附件。" : undefined);
  const picker = useRef<HTMLInputElement>(null);
  return (
    <span className="constella-chat__attachment-picker" title={reason}>
      <button
        type="button"
        className="constella-chat__attachment-control"
        aria-label={reason ? `添加附件：${reason}` : "添加附件"}
        disabled={disabled || !!unavailable || full}
        onClick={() => picker.current?.click()}
      >
        <Plus size={19} aria-hidden="true" />
      </button>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const { files } = event.currentTarget;
          if (files) addFiles(files);
          event.currentTarget.value = "";
        }}
      />
    </span>
  );
}
