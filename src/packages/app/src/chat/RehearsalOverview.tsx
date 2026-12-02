import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

interface Overview {
  events: {
    at: string;
    messageId: string;
    summary: string;
    decision: string;
  }[];
  notice: string | null;
}

export function RehearsalOverview({ group }: { group: string }) {
  const [result, setResult] = useState<Overview>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const next = await invoke<Overview>("constella_rehearsal", { group });
        if (!stopped) {
          setResult(next);
          setError(undefined);
        }
      } catch (failure) {
        if (!stopped) setError(String(failure));
      } finally {
        if (!stopped) timer = setTimeout(read, 3000);
      }
    }
    void read();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [group]);

  const notice = error ?? result?.notice;
  return (
    <div className="constella-chat__overview-events">
      {notice && <p role="alert">{notice}</p>}
      {result?.events.length ? (
        <ol>
          {[...result.events].reverse().map((event) => (
            <li key={event.messageId} data-decision={event.decision}>
              <time dateTime={event.at}>
                {new Date(event.at).toLocaleString("zh-CN")}
              </time>
              <p>{event.summary}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p>
          {result
            ? "暂无演练记录。"
            : error
              ? "无法读取演练记录。"
              : "正在读取演练记录…"}
        </p>
      )}
    </div>
  );
}
