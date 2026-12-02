import { File, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { inspectAttachment, revealAttachment } from "./attachment-api";
import { formatAttachmentSize } from "./attachments";

export function MessageAttachment({
  group,
  path,
  original,
}: {
  group: string;
  path: string;
  original: string;
}) {
  const name = path.split("/").at(-1)!;
  const element = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(false);
  const [file, setFile] =
    useState<Awaited<ReturnType<typeof inspectAttachment>>>();
  const [failedImage, setFailedImage] = useState(false);
  const [error, setError] = useState<string>();
  const [fullUrl, setFullUrl] = useState<string>();
  const [fullError, setFullError] = useState<string>();
  const opening = useRef(0);

  useEffect(() => {
    if (!element.current || !("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setVisible(entry.isIntersecting);
      },
      { rootMargin: "160px" },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let current = true;
    void inspectAttachment(group, path, true).then(
      (result) => {
        if (current) {
          setFile(result);
          setFailedImage(false);
        }
      },
      () => {
        if (current) setFile({ status: "missing" });
      },
    );
    return () => {
      current = false;
    };
  }, [group, path, visible]);

  const imageUrl =
    file?.status === "file" && !failedImage ? file.imageUrl : null;

  async function openImage() {
    dialog.current?.showModal();
    const request = ++opening.current;
    try {
      const result = await inspectAttachment(group, path, true, true);
      if (request !== opening.current || !dialog.current?.open) return;
      if (result.status !== "file") {
        dialog.current.close();
        setFile(result);
      } else if (result.imageUrl) {
        setFullUrl(result.imageUrl);
      } else {
        setFullError("无法加载原图。");
      }
    } catch {
      if (request === opening.current && dialog.current?.open)
        setFullError("无法加载原图。");
    }
  }

  return (
    <div className="constella-chat__message-attachment" ref={element}>
      {file?.status === "unsafe" ? (
        original
      ) : file?.status === "missing" ? (
        <span className="constella-chat__file-card" data-muted="true">
          <File size={16} aria-hidden="true" />
          {name} · 文件不见了
        </span>
      ) : file?.status === "file" && file.image && !failedImage ? (
        <>
          <button
            type="button"
            className="constella-chat__image-button"
            aria-label={`查看大图 ${name}`}
            onClick={() => void openImage()}
          >
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={name}
                onError={() => setFailedImage(true)}
              />
            ) : (
              <span className="constella-chat__file-card">
                <File size={16} aria-hidden="true" />
                {name}
              </span>
            )}
          </button>
          <dialog
            ref={dialog}
            className="constella-chat__image-dialog"
            aria-label={name}
            onClose={() => {
              opening.current++;
              setFullUrl(undefined);
              setFullError(undefined);
            }}
            onClick={(event) => {
              if (event.target === event.currentTarget)
                event.currentTarget.close();
            }}
          >
            <button
              type="button"
              className="constella-chat__attachment-control"
              aria-label="关闭大图"
              onClick={() => dialog.current?.close()}
            >
              <X size={19} aria-hidden="true" />
            </button>
            {(fullUrl || imageUrl) && (
              <img
                src={fullUrl || imageUrl || undefined}
                alt={name}
                onError={() => {
                  setFullUrl(undefined);
                  setFullError("无法显示原图。");
                }}
              />
            )}
            {!fullUrl && !imageUrl && !fullError && (
              <p role="status">正在加载图片…</p>
            )}
            {fullError && <p role="status">{fullError}</p>}
          </dialog>
        </>
      ) : (
        <button
          type="button"
          className="constella-chat__file-card"
          disabled={!file}
          title={name}
          onClick={() => {
            setError(undefined);
            void revealAttachment(group, path).catch(
              async (failure: unknown) => {
                try {
                  setFile(await inspectAttachment(group, path, false));
                } catch {
                  setFile({ status: "missing" });
                }
                setError(
                  typeof failure === "string"
                    ? failure
                    : "访达无法定位此文件。",
                );
              },
            );
          }}
        >
          <File size={16} aria-hidden="true" />
          <span>{name}</span>
          {file?.status === "file" && (
            <small>{formatAttachmentSize(file.size)}</small>
          )}
        </button>
      )}
      {error && file?.status === "file" && <small role="alert">{error}</small>}
    </div>
  );
}
