import { useEffect, useState } from "react";
import { SmallButton } from "../../settings/SettingsControls";
import { Row, Section } from "../../settings/SettingsPrimitives";
import type { RemotePaired, RemotePairing } from "./remote-api";
import {
  formatPairedDisplayName,
  formatPairingRemaining,
} from "./remote-helpers";

export interface RemotePairingSectionProps {
  paired: RemotePaired | null;
  pairing: RemotePairing | null;
  busy: boolean;
  onGenerateCode: (onGenerated: () => void) => void;
  onUnpair: (onUnpaired: () => void) => void;
}

export function RemotePairingSection({
  paired,
  pairing,
  busy,
  onGenerateCode,
  onUnpair,
}: RemotePairingSectionProps) {
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!paired) setConfirmUnpair(false);
  }, [paired]);

  const pairingExpiresAt = !paired ? (pairing?.expiresAt ?? null) : null;

  useEffect(() => {
    if (!pairingExpiresAt) return;
    const now = Date.now();
    setNowMs(now);
    const targetMs = Date.parse(pairingExpiresAt);
    if (Number.isNaN(targetMs) || targetMs <= now) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= targetMs) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pairingExpiresAt]);

  const pairedName = paired ? formatPairedDisplayName(paired) : null;
  const remaining = pairing
    ? formatPairingRemaining(pairing.expiresAt, nowMs)
    : null;
  const activePairing =
    !paired && pairing && remaining && !remaining.expired ? pairing : null;

  return (
    <Section title="配对">
      {pairedName ? (
        <Row
          title={`已配对：${pairedName}`}
          below={
            confirmUnpair ? (
              <div
                className="constella-remote__confirm"
                role="alertdialog"
                aria-label="确认解除配对"
              >
                <span>确定解除与「{pairedName}」的配对吗？</span>
                <div className="constella-remote__confirm-actions">
                  <SmallButton
                    variant="outline"
                    disabled={busy}
                    onClick={() => setConfirmUnpair(false)}
                  >
                    取消
                  </SmallButton>
                  <SmallButton
                    variant="destructive"
                    disabled={busy}
                    onClick={() => onUnpair(() => setConfirmUnpair(false))}
                  >
                    确认解除
                  </SmallButton>
                </div>
              </div>
            ) : undefined
          }
        >
          {!confirmUnpair && (
            <SmallButton
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmUnpair(true)}
            >
              解除配对
            </SmallButton>
          )}
        </Row>
      ) : activePairing && remaining ? (
        <div className="constella-remote__pairing">
          <div className="constella-remote__pairing-top">
            <span
              className="constella-remote__code"
              aria-label={`配对码 ${activePairing.code}`}
            >
              {activePairing.code}
            </span>
            <span
              className="constella-remote__countdown"
              role="timer"
              aria-label="剩余有效期"
            >
              {remaining.text}
            </span>
          </div>
          <p className="constella-remote__pairing-hint">
            在手机飞书里打开星汇机器人，把这串数字发给它
          </p>
        </div>
      ) : (
        <Row
          title="未配对"
          subtitle={
            pairing && remaining?.expired
              ? "配对码已过期，请重新生成。"
              : "在手机飞书里配对后即可远程发消息。"
          }
        >
          <SmallButton
            variant="default"
            disabled={busy}
            onClick={() => onGenerateCode(() => setNowMs(Date.now()))}
          >
            生成配对码
          </SmallButton>
        </Row>
      )}
    </Section>
  );
}
