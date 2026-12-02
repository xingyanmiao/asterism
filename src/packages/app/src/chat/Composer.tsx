import { Check, ChevronDown, Send } from "lucide-react";
import * as React from "react";
import { displayNameForId, kindAccentVar, memberDisplayName } from "./members";
import type { Member } from "./types";

export interface ComposerProps {
  groupId: string;
  members: readonly Member[];
  disabled?: boolean;
  onSend: (groupId: string, body: string, to: string[]) => void;
  placeholder?: string;
}

export function Composer({
  groupId,
  members,
  disabled = false,
  onSend,
  placeholder = "输入消息…",
}: ComposerProps) {
  const [body, setBody] = React.useState("");
  const [to, setTo] = React.useState<string[]>([]);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const taRef = React.useRef<HTMLTextAreaElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);

  const recipients = React.useMemo(
    () => members.filter((m) => !m.isMe),
    [members],
  );

  const toLabel = React.useMemo(() => {
    if (to.length === 0) return "全部";
    const names = to
      .map((id) => memberDisplayName(recipients, id))
      .slice(0, 2);
    const extra = to.length > 2 ? ` +${to.length - 2}` : "";
    return names.join("、") + extra;
  }, [to, recipients]);

  React.useEffect(() => {
    setTo([]);
    setMenuOpen(false);
  }, [groupId]);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onEsc);
    };
  }, [menuOpen]);

  const resize = React.useCallback(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, []);

  React.useEffect(() => {
    resize();
  }, [body, resize]);

  const submit = React.useCallback(() => {
    const text = body.trim();
    if (!text || disabled) return;
    onSend(groupId, text, to);
    setBody("");
    requestAnimationFrame(resize);
  }, [body, disabled, groupId, onSend, resize, to]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const toggleMember = (id: string) => {
    setTo((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div className="constella-chat__composer-wrap" data-slot="composer">
      <div className="constella-chat__composer" ref={wrapRef}>
        <div className="constella-chat__to">
          <button
            type="button"
            className="constella-chat__to-btn"
            data-targeted={to.length > 0 ? "true" : "false"}
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            disabled={disabled}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="constella-chat__to-prefix">发给</span>
            <span className="constella-chat__to-val">{toLabel}</span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          {menuOpen ? (
            <div className="constella-chat__to-menu" role="listbox">
              <button
                type="button"
                className="constella-chat__to-item"
                data-checked={to.length === 0 ? "true" : "false"}
                onClick={() => {
                  setTo([]);
                  setMenuOpen(false);
                }}
              >
                <span className="constella-chat__to-check" aria-hidden="true">
                  {to.length === 0 ? <Check size={13} /> : null}
                </span>
                <span className="constella-chat__to-name">全部成员</span>
              </button>
              {recipients.length > 0 ? (
                <div className="constella-chat__to-sep" role="separator" />
              ) : null}
              {recipients.map((m) => {
                const checked = to.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    className="constella-chat__to-item"
                    data-checked={checked ? "true" : "false"}
                    role="option"
                    aria-selected={checked}
                    onClick={() => toggleMember(m.id)}
                  >
                    <span
                      className="constella-chat__to-check"
                      aria-hidden="true"
                    >
                      {checked ? <Check size={13} /> : null}
                    </span>
                    <span
                      className="constella-chat__to-dot"
                      style={{ background: kindAccentVar(m.kind) }}
                      aria-hidden="true"
                    />
                    <span className="constella-chat__to-name">
                      {displayNameForId(m.id, m.name)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <textarea
          ref={taRef}
          className="constella-chat__textarea"
          value={body}
          disabled={disabled}
          placeholder={placeholder}
          rows={1}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="消息内容"
        />

        <button
          type="button"
          className="constella-chat__send"
          disabled={disabled || body.trim().length === 0}
          onClick={submit}
          aria-label="发送"
          title="发送 (Enter)"
        >
          <Send size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
