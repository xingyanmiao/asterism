import { useEffect, useState } from "react";
import { BotMark } from "@agent-hud/hud/BotMark";
import type { AgentProgress } from "./overview/types";

const sources = {
  claude: "claude",
  codex: "codex",
  gemini: "antigravity",
  cursor: "cursor",
  opencode: "opencode",
} as const;

export function useBotAnimation(active: boolean) {
  const [foreground, setForeground] = useState(false);
  useEffect(() => {
    if (!active) return;
    const update = () => setForeground(!document.hidden && document.hasFocus());
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [active]);
  return active && foreground;
}

export function MemberBot({
  member,
  enabled,
  light,
  size = 28,
}: {
  member: AgentProgress;
  enabled: boolean;
  light: boolean;
  size?: number;
}) {
  if (member.kind === "other") return <span>{Array.from(member.name)[0]}</span>;
  return (
    <BotMark
      source={sources[member.kind]}
      size={size}
      state={
        member.status === "error" || member.status === "partial"
          ? "idle"
          : member.status
      }
      enabled={enabled}
      light={light}
      staysBot
      awake
    />
  );
}
