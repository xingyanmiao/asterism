import { invoke } from "@tauri-apps/api/core";
import { ChatLayout } from "./ChatLayout";
import type { FlowNode, Group, Member, Message } from "./types";
import { useEffect, useState, type ReactNode } from "react";

interface Snapshot {
  groups: Group[];
  activeGroupId: string | null;
  participants: Member[];
  messages: Message[];
  flowNodes: FlowNode[];
  notice?: string;
}

export function ChatWindow({
  active = true,
  renderSettings,
}: {
  active?: boolean;
  renderSettings?: (group: Group | undefined) => ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    setError(undefined);

    async function refresh() {
      try {
        const data = await invoke<Snapshot>("constella_chat_snapshot", {
          selected,
        });
        if (!stopped) {
          setSnapshot(data);
          setError(undefined);
        }
      } catch (failure) {
        if (!stopped) {
          setError(
            typeof failure === "string"
              ? failure
              : "暂时无法读取群聊，星汇会自动重试。",
          );
        }
      } finally {
        if (!stopped) timer = setTimeout(refresh, 3000);
      }
    }

    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, selected]);

  const loading =
    !error &&
    (!snapshot ||
      (selected !== null &&
        snapshot.activeGroupId !== selected &&
        snapshot.groups.some((g) => g.id === selected)));
  const notice = error ?? (loading ? "正在读取群聊…" : snapshot?.notice);

  if (renderSettings) {
    const current = snapshot?.groups.find(
      (group) => group.id === snapshot.activeGroupId,
    );
    return renderSettings(loading || error ? undefined : current);
  }

  return (
    <main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {notice && (
        <p
          role={error || snapshot?.notice ? "alert" : "status"}
          style={{ padding: "8px 16px", margin: 0 }}
        >
          {notice}
        </p>
      )}
      <div style={{ flex: 1, minHeight: 0 }}>
        <ChatLayout
          groups={snapshot?.groups ?? []}
          activeGroupId={loading ? null : (snapshot?.activeGroupId ?? null)}
          members={loading ? [] : (snapshot?.participants ?? [])}
          messages={loading ? [] : (snapshot?.messages ?? [])}
          flowNodes={loading ? [] : (snapshot?.flowNodes ?? [])}
          callbacks={{
            onSelectGroup: setSelected,
            onSend: () => {},
            onOpenMessage: () => {},
          }}
          readOnly
        />
      </div>
    </main>
  );
}
