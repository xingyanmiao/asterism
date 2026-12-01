import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Puzzle, Settings } from "lucide-react";
import { useEffect, useState, type ComponentProps } from "react";
import { StatisticsWindow } from "../StatisticsWindow";
import { ChatWindow } from "../chat/ChatWindow";
import { Extensions } from "./Extensions";
import "./main-window.css";

const pages = [
  { id: "hud", title: "HUD", icon: HudIcon },
  { id: "chat", title: "群聊", icon: ChatIcon },
  { id: "extensions", title: "拓展", icon: Puzzle },
] as const;
type Page = (typeof pages)[number]["id"];

function HudIcon() {
  // The 22 × 11 HUD silhouette used by the native status icon.
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <rect
        x="1"
        y="6"
        width="20"
        height="10"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect
        x="3.5"
        y="8.5"
        width="15"
        height="5"
        rx="2"
        fill="currentColor"
        fillOpacity=".35"
      />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      aria-hidden
    >
      <circle cx="9" cy="6.1" r="3.45" />
      <circle cx="11.75" cy="10.85" r="3.45" />
      <circle cx="6.25" cy="10.85" r="3.45" />
    </svg>
  );
}

export default function MainWindow(
  props: ComponentProps<typeof StatisticsWindow>,
) {
  const [page, setPage] = useState<Page | null>(() =>
    isTauri() ? null : "hud",
  );
  const [settingsError, setSettingsError] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let revision = 0;
    const subscription = getCurrentWebviewWindow().listen<Page>(
      "constella:page",
      ({ payload }) => {
        if (stopped) return;
        revision += 1;
        setPage(payload);
      },
    );
    void subscription
      .then(async () => {
        if (stopped) return;
        const before = revision;
        const initial = await invoke<Page>("constella_page");
        if (!stopped && before === revision) setPage(initial);
      })
      .catch(() => {
        if (!stopped) setPage((current) => current ?? "hud");
      });
    return () => {
      stopped = true;
      void subscription.then(
        (unlisten) => unlisten(),
        () => {},
      );
    };
  }, []);

  function openSettings() {
    setSettingsError(false);
    if (isTauri()) {
      void invoke("hud_show_main").catch(() => setSettingsError(true));
    } else {
      window.open("?window=settings", "_blank");
    }
  }

  return (
    <div className="constella-main constella-colors" data-theme={props.theme}>
      <nav className="constella-rail" aria-label="星汇主窗口">
        {pages.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-label={title}
            aria-current={page === id ? "page" : undefined}
            data-tooltip={title}
            onClick={() => setPage(id)}
          >
            <Icon size={22} aria-hidden />
          </button>
        ))}
        <button
          type="button"
          aria-label="设置"
          data-tooltip="设置"
          onClick={openSettings}
        >
          <Settings size={22} aria-hidden />
        </button>
      </nav>
      <div className="constella-main-pages">
        {settingsError && (
          <p className="constella-settings-error" role="alert">
            暂时无法打开设置。
          </p>
        )}
        <section
          className="constella-main-page"
          hidden={page !== "hud"}
          aria-label="HUD"
        >
          <StatisticsWindow
            {...props}
            windowActive={props.windowActive && page === "hud"}
          />
        </section>
        <section
          className="constella-main-page"
          hidden={page !== "chat"}
          aria-label="群聊"
        >
          <ChatWindow active={props.windowActive && page === "chat"} />
        </section>
        {page === "extensions" && (
          <section className="constella-main-page" aria-label="拓展">
            <Extensions />
          </section>
        )}
      </div>
    </div>
  );
}
