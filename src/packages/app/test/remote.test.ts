import assert from "node:assert/strict";
import { test } from "node:test";
import {
  connectionDisplay,
  formatCountdown,
  formatPairedDisplayName,
  formatPairingRemaining,
  isUnsupportedRemoteError,
  remainingSeconds,
} from "../src/constella/remote/remote-helpers.ts";

test("formatCountdown formats seconds as mm:ss and clamps invalid or non-positive values", () => {
  assert.equal(formatCountdown(0), "00:00");
  assert.equal(formatCountdown(-12), "00:00");
  assert.equal(formatCountdown(Number.NaN), "00:00");
  assert.equal(formatCountdown(Number.POSITIVE_INFINITY), "00:00");
  assert.equal(formatCountdown(5), "00:05");
  assert.equal(formatCountdown(59), "00:59");
  assert.equal(formatCountdown(60), "01:00");
  assert.equal(formatCountdown(125), "02:05");
  assert.equal(formatCountdown(600), "10:00");
  assert.equal(formatCountdown(3661), "61:01");
  assert.equal(formatCountdown(12.9), "00:12");
});

test("remainingSeconds and formatPairingRemaining compute remaining time and expiry", () => {
  const base = Date.parse("2026-12-02T10:00:00.000Z");

  assert.equal(remainingSeconds("2026-12-02T10:05:00.000Z", base), 300);
  assert.equal(remainingSeconds("2026-12-02T10:00:00.200Z", base), 1);
  assert.equal(remainingSeconds("2026-12-02T10:00:00.000Z", base), 0);
  assert.equal(remainingSeconds("2026-12-02T09:59:59.000Z", base), 0);
  assert.equal(remainingSeconds("not-a-date", base), 0);

  assert.deepEqual(formatPairingRemaining("2026-12-02T10:02:05.000Z", base), {
    remainingSec: 125,
    text: "02:05",
    expired: false,
  });
  assert.deepEqual(formatPairingRemaining("2026-12-02T09:59:50.000Z", base), {
    remainingSec: 0,
    text: "00:00",
    expired: true,
  });
});

test("formatPairedDisplayName prefers trimmed name and falls back to last 6 chars of openId", () => {
  assert.equal(
    formatPairedDisplayName({ openId: "ou_1234567890abcdef", name: "星衍" }),
    "星衍",
  );
  assert.equal(
    formatPairedDisplayName({
      openId: "ou_1234567890abcdef",
      name: "  星衍  ",
    }),
    "星衍",
  );
  assert.equal(
    formatPairedDisplayName({ openId: "ou_1234567890abcdef", name: null }),
    "abcdef",
  );
  assert.equal(
    formatPairedDisplayName({ openId: "ou_1234567890abcdef", name: "   " }),
    "abcdef",
  );
  assert.equal(
    formatPairedDisplayName({ openId: "abc12", name: null }),
    "abc12",
  );
  assert.equal(
    formatPairedDisplayName({ openId: "123456", name: null }),
    "123456",
  );
});

test("connectionDisplay maps every connection state to Chinese label and dot color", () => {
  assert.deepEqual(connectionDisplay("off"), {
    label: "未连接",
    color: "gray",
  });
  assert.deepEqual(connectionDisplay("connecting"), {
    label: "连接中",
    color: "yellow",
  });
  assert.deepEqual(connectionDisplay("connected"), {
    label: "已连接",
    color: "green",
  });
  assert.deepEqual(connectionDisplay("error"), {
    label: "出错",
    color: "red",
  });
});

test("isUnsupportedRemoteError identifies missing Tauri commands", () => {
  assert.equal(
    isUnsupportedRemoteError("Command constella_remote_status not found"),
    true,
  );
  assert.equal(
    isUnsupportedRemoteError(new Error("unknown command: constella_remote")),
    true,
  );
  assert.equal(isUnsupportedRemoteError("当前版本不支持该功能"), true);
  assert.equal(isUnsupportedRemoteError("飞书 App Secret 校验失败"), false);
  assert.equal(isUnsupportedRemoteError(null), false);
});
