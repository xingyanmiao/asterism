import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findBestVariant,
  findModelSelection,
  formatVariantBadges,
  groupModels,
  inferModelCompany,
  searchGroupedModels,
} from "../src/constella/agent-settings.ts";
import type { ModelOption } from "../src/constella/extensions/types";

const CURSOR_RAW_LINES: readonly string[] = [
  "auto - Auto (current, default)",
  "gpt-5.3-codex-low - Codex 5.3 Low",
  "gpt-5.3-codex-low-fast - Codex 5.3 Low Fast",
  "gpt-5.3-codex - Codex 5.3",
  "gpt-5.3-codex-fast - Codex 5.3 Fast",
  "gpt-5.3-codex-high - Codex 5.3 High",
  "gpt-5.3-codex-high-fast - Codex 5.3 High Fast",
  "gpt-5.3-codex-xhigh - Codex 5.3 Extra High",
  "gpt-5.3-codex-xhigh-fast - Codex 5.3 Extra High Fast",
  "gpt-5.2 - GPT-5.2",
  "composer-2.5 - Composer 2.5",
  "claude-opus-5-thinking-high - Claude Opus 5 1M Thinking",
  "claude-opus-5-thinking-high-fast - Claude Opus 5 1M Thinking Fast",
  "gpt-5.6-sol-high - GPT-5.6 Sol 1M High",
  "gpt-5.6-sol-high-fast - GPT-5.6 Sol 1M High Fast",
  "gpt-5.6-sol-xhigh - GPT-5.6 Sol 1M Extra High",
  "gpt-5.6-sol-xhigh-fast - GPT-5.6 Sol 1M Extra High Fast",
  "claude-fable-5-thinking-high - Claude Fable 5 1M Thinking (NO ZDR)",
  "claude-fable-5-thinking-xhigh - Claude Fable 5 1M Extra High Thinking (NO ZDR)",
  "cursor-grok-4.5-high - Grok 4.5",
  "cursor-grok-4.5-high-fast - Grok 4.5 Fast",
  "claude-sonnet-5-thinking-high - Claude Sonnet 5 1M Thinking",
  "claude-sonnet-5-thinking-xhigh - Claude Sonnet 5 1M Extra High Thinking",
  "gpt-5.6-luna-high - GPT-5.6 Luna 1M High",
  "grok-4.7-low - Grok 4.7  Low",
  "grok-4.7-low-fast - Grok 4.7  Low Fast\u200b\u200b",
  "grok-4.7-medium - Grok 4.7  Medium",
  "grok-4.7-medium-fast - Grok 4.7  Medium Fast\u200b\u200b",
  "grok-4.7-high - Grok 4.7  High",
  "grok-4.7-high-fast - Grok 4.7  High Fast\u200b\u200b",
  "grok-4.7-xhigh - Grok 4.7  Extra High",
  "grok-4.7-xhigh-fast - Grok 4.7  Extra High Fast\u200b\u200b",
  "cursor-grok-4.6-low - Grok 4.6 Low",
  "cursor-grok-4.6-low-fast - Grok 4.6 Low Fast",
  "cursor-grok-4.6-medium - Grok 4.6 Medium",
  "cursor-grok-4.6-medium-fast - Grok 4.6 Medium Fast",
  "cursor-grok-4.6-high - Grok 4.6",
  "cursor-grok-4.6-high-fast - Grok 4.6 Fast",
  "cursor-grok-4.6-xhigh - Grok 4.6 Extra High",
  "cursor-grok-4.6-xhigh-fast - Grok 4.6 Extra High Fast",
  "composer-2.5-fast - Composer 2.5 Fast",
  "claude-opus-5-5-low - Claude Opus 5.5 1M Low",
  "claude-opus-5-5-low-fast - Claude Opus 5.5 1M Low Fast",
  "claude-opus-5-5-medium - Claude Opus 5.5 1M",
  "claude-opus-5-5-medium-fast - Claude Opus 5.5 1M Fast",
  "claude-opus-5-5-high - Claude Opus 5.5 1M High",
  "claude-opus-5-5-high-fast - Claude Opus 5.5 1M High Fast",
  "claude-opus-5-5-xhigh - Claude Opus 5.5 1M Extra High",
  "claude-opus-5-5-xhigh-fast - Claude Opus 5.5 1M Extra High Fast",
  "claude-opus-5-5-max - Claude Opus 5.5 1M Max",
  "claude-opus-5-5-max-fast - Claude Opus 5.5 1M Max Fast",
  "claude-opus-5-low - Claude Opus 5 1M Low",
  "claude-opus-5-low-fast - Claude Opus 5 1M Low Fast",
  "claude-opus-5-medium - Claude Opus 5 1M Medium",
  "claude-opus-5-medium-fast - Claude Opus 5 1M Medium Fast",
  "claude-opus-5-high - Claude Opus 5 1M",
  "claude-opus-5-high-fast - Claude Opus 5 1M Fast",
  "claude-opus-5-thinking-low - Claude Opus 5 1M Low Thinking",
  "claude-opus-5-thinking-low-fast - Claude Opus 5 1M Low Thinking Fast",
  "claude-opus-5-thinking-medium - Claude Opus 5 1M Medium Thinking",
  "claude-opus-5-thinking-medium-fast - Claude Opus 5 1M Medium Thinking Fast",
  "claude-opus-5-thinking-xhigh - Claude Opus 5 1M Extra High Thinking",
  "claude-opus-5-thinking-xhigh-fast - Claude Opus 5 1M Extra High Thinking Fast",
  "claude-opus-5-thinking-max - Claude Opus 5 1M Max Thinking",
  "claude-opus-5-thinking-max-fast - Claude Opus 5 1M Max Thinking Fast",
  "claude-opus-4-8-low - Claude Opus 4.8 1M Low",
  "claude-opus-4-8-medium - Claude Opus 4.8 1M Medium",
  "claude-opus-4-8-high - Claude Opus 4.8 1M",
  "claude-opus-4-8-xhigh - Claude Opus 4.8 1M Extra High",
  "claude-opus-4-8-max - Claude Opus 4.8 1M Max",
  "claude-opus-4-8-thinking-low - Claude Opus 4.8 1M Low Thinking",
  "claude-opus-4-8-thinking-medium - Claude Opus 4.8 1M Medium Thinking",
  "claude-opus-4-8-thinking-high - Claude Opus 4.8 1M Thinking",
  "claude-opus-4-8-thinking-xhigh - Claude Opus 4.8 1M Extra High Thinking",
  "claude-opus-4-8-thinking-max - Claude Opus 4.8 1M Max Thinking",
  "gemini-4-neon-low - Gemini 4 Neon  Low",
  "gemini-4-neon-medium - Gemini 4 Neon  Medium",
  "gemini-4-neon-high - Gemini 4 Neon  High",
  "gemini-4-neon-xhigh - Gemini 4 Neon  Extra High",
  "gemini-4-carbon-low - Gemini 4 Carbon  Low",
  "gemini-4-carbon-medium - Gemini 4 Carbon  Medium",
  "gemini-4-carbon-high - Gemini 4 Carbon  High",
  "gemini-4-hydrogen-low - Gemini 4 Hydrogen  Low",
  "gemini-4-hydrogen-medium - Gemini 4 Hydrogen  Medium",
  "gemini-4-hydrogen-high - Gemini 4 Hydrogen  High",
  "gemini-4-hydrogen-xhigh - Gemini 4 Hydrogen  Extra High",
  "gemini-4-argon-low - Gemini 4 Argon  Low",
  "gemini-4-argon-medium - Gemini 4 Argon  Medium",
  "gemini-4-argon-high - Gemini 4 Argon  High",
  "muse-wonder-1.0-minimal - Muse Wonder  Minimal",
  "muse-wonder-1.0-low - Muse Wonder  Low",
  "muse-wonder-1.0-medium - Muse Wonder  Medium",
  "muse-wonder-1.0-high - Muse Wonder  High",
  "muse-wonder-1.0-xhigh - Muse Wonder  Extra High",
  "muse-wonder-1.0-max - Muse Wonder  Max",
  "gpt-5.6-sol-none - GPT-5.6 Sol 1M None",
  "gpt-5.6-sol-none-fast - GPT-5.6 Sol 1M None Fast",
  "gpt-5.6-sol-low - GPT-5.6 Sol 1M Low",
  "gpt-5.6-sol-low-fast - GPT-5.6 Sol 1M Low Fast",
  "gpt-5.6-sol-medium - GPT-5.6 Sol 1M",
  "gpt-5.6-sol-medium-fast - GPT-5.6 Sol 1M Fast",
  "gpt-5.6-sol-max - GPT-5.6 Sol 1M Max",
  "gpt-5.6-sol-max-fast - GPT-5.6 Sol 1M Max Fast",
  "gpt-5.5-none - GPT-5.5 1M None",
  "gpt-5.5-none-fast - GPT-5.5 None Fast",
  "gpt-5.5-low - GPT-5.5 1M Low",
  "gpt-5.5-low-fast - GPT-5.5 Low Fast",
  "gpt-5.5-medium - GPT-5.5 1M",
  "gpt-5.5-medium-fast - GPT-5.5 Fast",
  "gpt-5.5-high - GPT-5.5 1M High",
  "gpt-5.5-high-fast - GPT-5.5 High Fast",
  "gpt-5.5-extra-high - GPT-5.5 1M Extra High",
  "gpt-5.5-extra-high-fast - GPT-5.5 Extra High Fast",
  "claude-fable-5-2-low - Claude Fable 5.2 1M Low (NO ZDR)",
  "claude-fable-5-2-low-fast - Claude Fable 5.2 1M Low Fast (NO ZDR)",
  "claude-fable-5-2-medium - Claude Fable 5.2 1M Medium (NO ZDR)",
  "claude-fable-5-2-medium-fast - Claude Fable 5.2 1M Medium Fast (NO ZDR)",
  "claude-fable-5-2-high - Claude Fable 5.2 1M (NO ZDR)",
  "claude-fable-5-2-high-fast - Claude Fable 5.2 1M Fast (NO ZDR)",
  "claude-fable-5-2-xhigh - Claude Fable 5.2 1M Extra High (NO ZDR)",
  "claude-fable-5-2-xhigh-fast - Claude Fable 5.2 1M Extra High Fast (NO ZDR)",
  "claude-fable-5-2-max - Claude Fable 5.2 1M Max (NO ZDR)",
  "claude-fable-5-2-max-fast - Claude Fable 5.2 1M Max Fast (NO ZDR)",
  "claude-fable-5-1-low - Claude Fable 5.1 1M Low (NO ZDR)",
  "claude-fable-5-1-medium - Claude Fable 5.1 1M Medium (NO ZDR)",
  "claude-fable-5-1-high - Claude Fable 5.1 1M (NO ZDR)",
  "claude-fable-5-1-xhigh - Claude Fable 5.1 1M Extra High (NO ZDR)",
  "claude-fable-5-1-max - Claude Fable 5.1 1M Max (NO ZDR)",
  "claude-fable-5-1-thinking-low - Claude Fable 5.1 1M Low Thinking (NO ZDR)",
  "claude-fable-5-1-thinking-medium - Claude Fable 5.1 1M Medium Thinking (NO ZDR)",
  "claude-fable-5-1-thinking-high - Claude Fable 5.1 1M Thinking (NO ZDR)",
  "claude-fable-5-1-thinking-xhigh - Claude Fable 5.1 1M Extra High Thinking (NO ZDR)",
  "claude-fable-5-1-thinking-max - Claude Fable 5.1 1M Max Thinking (NO ZDR)",
  "claude-fable-5-low - Claude Fable 5 1M Low (NO ZDR)",
  "claude-fable-5-medium - Claude Fable 5 1M Medium (NO ZDR)",
  "claude-fable-5-high - Claude Fable 5 1M (NO ZDR)",
  "claude-fable-5-xhigh - Claude Fable 5 1M Extra High (NO ZDR)",
  "claude-fable-5-max - Claude Fable 5 1M Max (NO ZDR)",
  "claude-fable-5-thinking-low - Claude Fable 5 1M Low Thinking (NO ZDR)",
  "claude-fable-5-thinking-medium - Claude Fable 5 1M Medium Thinking (NO ZDR)",
  "claude-fable-5-thinking-max - Claude Fable 5 1M Max Thinking (NO ZDR)",
  "cursor-grok-4.5-low - Grok 4.5 Low",
  "cursor-grok-4.5-low-fast - Grok 4.5 Low Fast",
  "cursor-grok-4.5-medium - Grok 4.5 Medium",
  "cursor-grok-4.5-medium-fast - Grok 4.5 Medium Fast",
  "gemini-3.8-flash-low - Gemini 3.8 Flash Low",
  "gemini-3.8-flash-medium - Gemini 3.8 Flash Medium",
  "gemini-3.8-flash-high - Gemini 3.8 Flash High",
  "muse-spark-1.3-minimal - Muse Spark 1.3 1M Minimal",
  "muse-spark-1.3-low - Muse Spark 1.3 1M Low",
  "muse-spark-1.3-medium - Muse Spark 1.3 1M Medium",
  "muse-spark-1.3-high - Muse Spark 1.3 1M",
  "muse-spark-1.3-xhigh - Muse Spark 1.3 1M Extra High",
  "muse-spark-1.3-max - Muse Spark 1.3 1M Max",
  "gpt-5.6-terra-none - GPT-5.6 Terra 1M None",
  "gpt-5.6-terra-none-fast - GPT-5.6 Terra 1M None Fast",
  "gpt-5.6-terra-low - GPT-5.6 Terra 1M Low",
  "gpt-5.6-terra-low-fast - GPT-5.6 Terra 1M Low Fast",
  "gpt-5.6-terra-medium - GPT-5.6 Terra 1M",
  "gpt-5.6-terra-medium-fast - GPT-5.6 Terra 1M Fast",
  "gpt-5.6-terra-high - GPT-5.6 Terra 1M High",
  "gpt-5.6-terra-high-fast - GPT-5.6 Terra 1M High Fast",
  "gpt-5.6-terra-xhigh - GPT-5.6 Terra 1M Extra High",
  "gpt-5.6-terra-xhigh-fast - GPT-5.6 Terra 1M Extra High Fast",
  "gpt-5.6-terra-max - GPT-5.6 Terra 1M Max",
  "gpt-5.6-terra-max-fast - GPT-5.6 Terra 1M Max Fast",
  "claude-sonnet-5-5-low - Claude Sonnet 5.5  Low",
  "claude-sonnet-5-5-medium - Claude Sonnet 5.5  Medium",
  "claude-sonnet-5-5-high - Claude Sonnet 5.5  High",
  "claude-sonnet-5-5-xhigh - Claude Sonnet 5.5  Extra High",
  "claude-sonnet-5-5-max - Claude Sonnet 5.5  Max",
  "claude-sonnet-5-low - Claude Sonnet 5 1M Low",
  "claude-sonnet-5-medium - Claude Sonnet 5 1M Medium",
  "claude-sonnet-5-high - Claude Sonnet 5 1M",
  "claude-sonnet-5-xhigh - Claude Sonnet 5 1M Extra High",
  "claude-sonnet-5-max - Claude Sonnet 5 1M Max",
  "claude-sonnet-5-thinking-low - Claude Sonnet 5 1M Low Thinking",
  "claude-sonnet-5-thinking-medium - Claude Sonnet 5 1M Medium Thinking",
  "claude-sonnet-5-thinking-max - Claude Sonnet 5 1M Max Thinking",
  "claude-4.6-sonnet-medium - Claude Sonnet 4.6 1M",
  "claude-4.6-sonnet-medium-thinking - Claude Sonnet 4.6 1M Thinking",
  "claude-opus-4-7-low - Claude Opus 4.7 1M Low",
  "claude-opus-4-7-low-fast - Claude Opus 4.7 1M Low Fast",
  "claude-opus-4-7-medium - Claude Opus 4.7 1M Medium",
  "claude-opus-4-7-medium-fast - Claude Opus 4.7 1M Medium Fast",
  "claude-opus-4-7-high - Claude Opus 4.7 1M High",
  "claude-opus-4-7-high-fast - Claude Opus 4.7 1M High Fast",
  "claude-opus-4-7-xhigh - Claude Opus 4.7 1M",
  "claude-opus-4-7-xhigh-fast - Claude Opus 4.7 1M Fast",
  "claude-opus-4-7-max - Claude Opus 4.7 1M Max",
  "claude-opus-4-7-max-fast - Claude Opus 4.7 1M Max Fast",
  "claude-opus-4-7-thinking-low - Claude Opus 4.7 1M Low Thinking",
  "claude-opus-4-7-thinking-low-fast - Claude Opus 4.7 1M Low Thinking Fast",
  "claude-opus-4-7-thinking-medium - Claude Opus 4.7 1M Medium Thinking",
  "claude-opus-4-7-thinking-medium-fast - Claude Opus 4.7 1M Medium Thinking Fast",
  "claude-opus-4-7-thinking-high - Claude Opus 4.7 1M High Thinking",
  "claude-opus-4-7-thinking-high-fast - Claude Opus 4.7 1M High Thinking Fast",
  "claude-opus-4-7-thinking-xhigh - Claude Opus 4.7 1M Thinking",
  "claude-opus-4-7-thinking-xhigh-fast - Claude Opus 4.7 1M Thinking Fast",
  "claude-opus-4-7-thinking-max - Claude Opus 4.7 1M Max Thinking",
  "claude-opus-4-7-thinking-max-fast - Claude Opus 4.7 1M Max Thinking Fast",
  "gpt-5.4-low - GPT-5.4 1M Low",
  "gpt-5.4-medium - GPT-5.4 1M",
  "gpt-5.4-medium-fast - GPT-5.4 Fast",
  "gpt-5.4-high - GPT-5.4 1M High",
  "gpt-5.4-high-fast - GPT-5.4 High Fast",
  "gpt-5.4-xhigh - GPT-5.4 1M Extra High",
  "gpt-5.4-xhigh-fast - GPT-5.4 Extra High Fast",
  "claude-4.6-opus-high - Claude Opus 4.6 1M",
  "claude-4.6-opus-max - Claude Opus 4.6 1M Max",
  "claude-4.6-opus-high-thinking - Claude Opus 4.6 1M Thinking",
  "claude-4.6-opus-max-thinking - Claude Opus 4.6 1M Max Thinking",
  "claude-4.5-opus-high - Claude Opus 4.5",
  "claude-4.5-opus-high-thinking - Claude Opus 4.5 Thinking",
  "gpt-5.2-low - GPT-5.2 Low",
  "gpt-5.2-low-fast - GPT-5.2 Low Fast",
  "gpt-5.2-fast - GPT-5.2 Fast",
  "gpt-5.2-high - GPT-5.2 High",
  "gpt-5.2-high-fast - GPT-5.2 High Fast",
  "gpt-5.2-xhigh - GPT-5.2 Extra High",
  "gpt-5.2-xhigh-fast - GPT-5.2 Extra High Fast",
  "gpt-5.6-luna-none - GPT-5.6 Luna 1M None",
  "gpt-5.6-luna-none-fast - GPT-5.6 Luna 1M None Fast",
  "gpt-5.6-luna-low - GPT-5.6 Luna 1M Low",
  "gpt-5.6-luna-low-fast - GPT-5.6 Luna 1M Low Fast",
  "gpt-5.6-luna-medium - GPT-5.6 Luna 1M",
  "gpt-5.6-luna-medium-fast - GPT-5.6 Luna 1M Fast",
  "gpt-5.6-luna-high-fast - GPT-5.6 Luna 1M High Fast",
  "gpt-5.6-luna-xhigh - GPT-5.6 Luna 1M Extra High",
  "gpt-5.6-luna-xhigh-fast - GPT-5.6 Luna 1M Extra High Fast",
  "gpt-5.6-luna-max - GPT-5.6 Luna 1M Max",
  "gpt-5.6-luna-max-fast - GPT-5.6 Luna 1M Max Fast",
  "gemini-3.1-pro - Gemini 3.1 Pro",
  "gpt-5.4-mini-none - GPT-5.4 Mini None",
  "gpt-5.4-mini-low - GPT-5.4 Mini Low",
  "gpt-5.4-mini-medium - GPT-5.4 Mini",
  "gpt-5.4-mini-high - GPT-5.4 Mini High",
  "gpt-5.4-mini-xhigh - GPT-5.4 Mini Extra High",
  "gpt-5.4-nano-none - GPT-5.4 Nano None",
  "gpt-5.4-nano-low - GPT-5.4 Nano Low",
  "gpt-5.4-nano-medium - GPT-5.4 Nano",
  "gpt-5.4-nano-high - GPT-5.4 Nano High",
  "gpt-5.4-nano-xhigh - GPT-5.4 Nano Extra High",
  "claude-haiku-5-5-low - Claude Haiku 5.5  Low No Thinking",
  "claude-haiku-5-5-medium - Claude Haiku 5.5  Medium No Thinking",
  "claude-haiku-5-5-high - Claude Haiku 5.5  High No Thinking",
  "claude-haiku-5-5-xhigh - Claude Haiku 5.5  Extra High No Thinking",
  "claude-haiku-5-5-max - Claude Haiku 5.5  Max No Thinking",
  "claude-haiku-5-5-thinking-low - Claude Haiku 5.5  Low",
  "claude-haiku-5-5-thinking-medium - Claude Haiku 5.5  Medium",
  "claude-haiku-5-5-thinking-high - Claude Haiku 5.5  High",
  "claude-haiku-5-5-thinking-xhigh - Claude Haiku 5.5  Extra High",
  "claude-haiku-5-5-thinking-max - Claude Haiku 5.5  Max",
  "claude-4.5-sonnet - Claude Sonnet 4.5",
  "claude-4.5-sonnet-thinking - Claude Sonnet 4.5 Thinking",
  "gpt-5.1-low - GPT-5.1 Low",
  "gpt-5.1 - GPT-5.1",
  "gpt-5.1-high - GPT-5.1 High",
  "gemini-3-flash - Gemini 3 Flash",
  "gemini-3.5-flash - Gemini 3.5 Flash",
  "claude-4-sonnet - Claude Sonnet 4",
  "claude-4-sonnet-thinking - Claude Sonnet 4 Thinking",
  "gpt-5-mini - GPT-5 Mini",
  "kimi-k3-low - Kimi K3 Low",
  "kimi-k3-high - Kimi K3 High",
  "kimi-k3-max - Kimi K3",
  "kimi-k2.7-code - Kimi K2.7 Code",
  "glm-5.2-high - GLM 5.2",
  "glm-5.2-max - GLM 5.2 Max",
  "deepseek-v41-flash-1017-none - DeepSeek V4.1 Flash 1017 None",
  "deepseek-v41-flash-1017-low - DeepSeek V4.1 Flash 1017 Low",
  "deepseek-v41-flash-1017-medium - DeepSeek V4.1 Flash 1017 Medium",
  "deepseek-v41-flash-1017-high - DeepSeek V4.1 Flash 1017 High",
  "deepseek-v41-flash-1017-max - DeepSeek V4.1 Flash 1017 Max",
];

const AGY_RAW_LINES: readonly string[] = [
  "gemini-4-neon-high\tGemini 4 Neon (High)",
  "gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)",
  "gemini-4-neon-medium\tGemini 4 Neon (Medium)",
  "gemini-4-neon-low\tGemini 4 Neon (Low)",
  "gemini-4-carbon-medium\tGemini 4 Carbon (Medium)",
  "gemini-4-carbon-high\tGemini 4 Carbon (High)",
  "gemini-4-carbon-low\tGemini 4 Carbon (Low)",
  "gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)",
  "gemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)",
  "gemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)",
  "gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)",
  "gemini-pro-orchestrator-neon\tOrchestrator (Neon)",
  "gemini-pro-orchestrator\tOrchestrator (Carbon)",
  "gemini-pro-orchestrator-argon\tOrchestrator (Argon)",
  "claude-opus-5-5-low\tClaude Opus 5.5 (Low)",
  "claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)",
  "claude-opus-5-5-high\tClaude Opus 5.5 (High)",
  "claude-sonnet-5-5-low\tClaude Sonnet 5.5 (Low)",
  "claude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)",
  "claude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)",
];

function parseDashLines(lines: readonly string[]): ModelOption[] {
  return lines.map((line) => {
    const idx = line.indexOf(" - ");
    assert.ok(idx > 0, `expected " - " separator in line: ${line}`);
    return { id: line.slice(0, idx), label: line.slice(idx + 3) };
  });
}

function parseTabLines(lines: readonly string[]): ModelOption[] {
  return lines.map((line) => {
    const idx = line.indexOf("\t");
    assert.ok(idx > 0, `expected tab separator in line: ${line}`);
    return { id: line.slice(0, idx), label: line.slice(idx + 1) };
  });
}

function collectAllIds(groups: ReturnType<typeof groupModels>): {
  count: number;
  ids: Set<string>;
} {
  const list = groups.flatMap((g) => g.models).flatMap((m) => m.variants);
  return { count: list.length, ids: new Set(list.map((v) => v.id)) };
}

test("groupModels preserves every model from models-cursor.txt with exact companies and variants", () => {
  const input = parseDashLines(CURSOR_RAW_LINES);
  const groups = groupModels(input);

  // Zero-loss invariant: input id set === output variant id set, same count
  const { count, ids } = collectAllIds(groups);
  const inputIds = new Set(input.map((m) => m.id));
  assert.equal(count, input.length);
  assert.deepEqual(ids, inputIds);

  // Expected companies present
  assert.deepEqual(
    groups.map((g) => g.company),
    ["Anthropic", "OpenAI", "Google", "xAI", "Cursor", "DeepSeek", "其他"],
  );

  // Claude Opus 5.5 1M: effort + fast, defaults to medium
  const opus55 = findModelSelection(groups, "claude-opus-5-5-high-fast");
  assert.ok(opus55);
  assert.equal(opus55.company, "Anthropic");
  assert.equal(opus55.model.name, "Claude Opus 5.5 1M");
  assert.equal(opus55.model.variants.length, 10);
  assert.deepEqual(opus55.model.efforts, [
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  assert.equal(opus55.model.hasFast, true);
  assert.equal(opus55.model.hasThinkingToggle, false);
  assert.equal(opus55.model.defaultVariant.id, "claude-opus-5-5-medium");
  assert.equal(opus55.variant.effort, "high");
  assert.equal(opus55.variant.fast, true);
  assert.equal(opus55.variant.thinking, false);

  // Claude Opus 5 1M: thinking + non-thinking + fast
  const opus5 = findModelSelection(groups, "claude-opus-5-thinking-xhigh-fast");
  assert.ok(opus5);
  assert.equal(opus5.model.name, "Claude Opus 5 1M");
  assert.equal(opus5.model.variants.length, 16);
  assert.equal(opus5.model.hasFast, true);
  assert.equal(opus5.model.hasThinkingToggle, true);
  assert.equal(opus5.model.defaultVariant.id, "claude-opus-5-medium");
  assert.deepEqual(formatVariantBadges(opus5.variant, opus5.model), [
    "Extra",
    "快速",
    "深度思考",
  ]);

  // Claude Fable 5.2 preserves (NO ZDR) qualifier
  const fable52 = findModelSelection(groups, "claude-fable-5-2-low-fast");
  assert.ok(fable52);
  assert.equal(fable52.model.name, "Claude Fable 5.2 1M (NO ZDR)");
  assert.equal(fable52.model.variants.length, 10);

  // Claude Haiku 5.5: "No Thinking" vs "-thinking-" toggle
  const haikuNoThink = findModelSelection(groups, "claude-haiku-5-5-low");
  const haikuThink = findModelSelection(
    groups,
    "claude-haiku-5-5-thinking-low",
  );
  assert.ok(haikuNoThink && haikuThink);
  assert.equal(haikuNoThink.model.name, "Claude Haiku 5.5");
  assert.equal(haikuNoThink.model.key, haikuThink.model.key);
  assert.equal(haikuNoThink.model.hasThinkingToggle, true);
  assert.equal(haikuNoThink.variant.thinking, false);
  assert.equal(haikuThink.variant.thinking, true);

  // Suffix order "<effort>-thinking": claude-4.6-opus
  const opus46 = findModelSelection(groups, "claude-4.6-opus-max-thinking");
  assert.ok(opus46);
  assert.equal(opus46.model.name, "Claude Opus 4.6 1M");
  assert.equal(opus46.model.variants.length, 4);
  assert.equal(opus46.model.hasThinkingToggle, true);
  assert.equal(opus46.model.defaultVariant.id, "claude-4.6-opus-high");

  // GPT-5.6 Luna 1M: none..max + fast
  const luna = findModelSelection(groups, "gpt-5.6-luna-none-fast");
  assert.ok(luna);
  assert.equal(luna.company, "OpenAI");
  assert.equal(luna.model.name, "GPT-5.6 Luna 1M");
  assert.equal(luna.model.variants.length, 12);
  assert.deepEqual(luna.model.efforts, [
    "none",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  assert.equal(luna.model.defaultVariant.id, "gpt-5.6-luna-medium");

  // GPT-5.5: "-extra-high" maps to xhigh
  const gpt55 = findModelSelection(groups, "gpt-5.5-extra-high-fast");
  assert.ok(gpt55);
  assert.equal(gpt55.model.name, "GPT-5.5 1M");
  assert.equal(gpt55.variant.effort, "xhigh");
  assert.equal(gpt55.variant.fast, true);

  // Codex 5.3: unsuffixed default variant + low/high/xhigh + fast
  const codex53 = findModelSelection(groups, "gpt-5.3-codex");
  assert.ok(codex53);
  assert.equal(codex53.company, "OpenAI");
  assert.equal(codex53.model.name, "Codex 5.3");
  assert.equal(codex53.variant.isDefault, true);
  assert.equal(codex53.model.defaultVariant.id, "gpt-5.3-codex");
  assert.deepEqual(codex53.model.efforts, [null, "low", "high", "xhigh"]);

  // xAI: grok-4.7 cleans zero-width chars & double spaces; cursor-grok goes to xAI
  const grok47 = findModelSelection(groups, "grok-4.7-low-fast");
  assert.ok(grok47);
  assert.equal(grok47.company, "xAI");
  assert.equal(grok47.model.name, "Grok 4.7");
  assert.equal(grok47.model.variants.length, 8);

  const cursorGrok = findModelSelection(groups, "cursor-grok-4.6-high");
  assert.ok(cursorGrok);
  assert.equal(cursorGrok.company, "xAI");
  assert.equal(cursorGrok.model.name, "Grok 4.6");

  // Cursor company: auto + composer-2.5
  const cursorGroup = groups.find((g) => g.company === "Cursor");
  assert.ok(cursorGroup);
  assert.deepEqual(
    cursorGroup.models.map((m) => m.key),
    ["auto", "composer-2.5"],
  );
  const composer = cursorGroup.models[1]!;
  assert.equal(composer.hasFast, true);
  assert.equal(composer.defaultVariant.id, "composer-2.5");

  // DeepSeek + 其他 (Muse / Kimi / GLM)
  const deepseek = findModelSelection(groups, "deepseek-v41-flash-1017-medium");
  assert.ok(deepseek);
  assert.equal(deepseek.company, "DeepSeek");
  assert.equal(deepseek.model.name, "DeepSeek V4.1 Flash 1017");

  const muse = findModelSelection(groups, "muse-wonder-1.0-minimal");
  assert.ok(muse);
  assert.equal(muse.company, "其他");
  assert.equal(muse.model.name, "Muse Wonder");
  assert.equal(muse.variant.effort, "minimal");
});

test("groupModels preserves every model from models-agy.txt and cleans parenthesized efforts", () => {
  const input = parseTabLines(AGY_RAW_LINES);
  const groups = groupModels(input);

  const { count, ids } = collectAllIds(groups);
  assert.equal(count, input.length);
  assert.deepEqual(ids, new Set(input.map((m) => m.id)));

  assert.deepEqual(
    groups.map((g) => g.company),
    ["Anthropic", "Google"],
  );

  const neon = findModelSelection(groups, "gemini-4-neon-xhigh");
  assert.ok(neon);
  assert.equal(neon.company, "Google");
  assert.equal(neon.model.name, "Gemini 4 Neon");
  assert.deepEqual(neon.model.efforts, ["low", "medium", "high", "xhigh"]);
  assert.equal(neon.model.defaultVariant.id, "gemini-4-neon-medium");
  assert.equal(neon.variant.effort, "xhigh");

  // Orchestrator models stay distinct single-variant models under Google
  const orchNeon = findModelSelection(groups, "gemini-pro-orchestrator-neon");
  const orchCarbon = findModelSelection(groups, "gemini-pro-orchestrator");
  assert.ok(orchNeon && orchCarbon);
  assert.equal(orchNeon.company, "Google");
  assert.equal(orchNeon.model.name, "Orchestrator (Neon)");
  assert.equal(orchNeon.model.variants.length, 1);
  assert.equal(orchCarbon.model.name, "Orchestrator (Carbon)");
  assert.equal(orchCarbon.model.variants.length, 1);

  const agyOpus = findModelSelection(groups, "claude-opus-5-5-low");
  assert.ok(agyOpus);
  assert.equal(agyOpus.company, "Anthropic");
  assert.equal(agyOpus.model.name, "Claude Opus 5.5");
  assert.equal(agyOpus.model.defaultVariant.id, "claude-opus-5-5-medium");
});

test("company rules cover Claude aliases, Codex, o-series, OpenCode, and unparseable fallbacks", () => {
  assert.equal(inferModelCompany("opus", "Opus"), "Anthropic");
  assert.equal(inferModelCompany("claude-opus-5-5", "Opus 5.5"), "Anthropic");
  assert.equal(inferModelCompany("gpt-6.2-sol", "GPT-6.2 Sol"), "OpenAI");
  assert.equal(inferModelCompany("o3", "o3"), "OpenAI");
  assert.equal(inferModelCompany("o4-mini-high", "o4-mini High"), "OpenAI");
  assert.equal(
    inferModelCompany("opencode/big-pickle", "opencode/big-pickle"),
    "OpenCode",
  );
  assert.equal(
    inferModelCompany("opencode/gpt-5", "opencode/gpt-5"),
    "OpenCode",
  );
  assert.equal(inferModelCompany("custom-weird-1", "Custom Weird"), "其他");

  const mixed: ModelOption[] = [
    { id: "opus", label: "Opus" },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "opencode/big-pickle", label: "opencode/big-pickle" },
    { id: "unparseable-raw-id", label: "Unparseable Raw" },
    { id: "-high", label: "-high" },
  ];
  const groups = groupModels(mixed);
  const { count, ids } = collectAllIds(groups);
  assert.equal(count, mixed.length);
  assert.deepEqual(ids, new Set(mixed.map((m) => m.id)));
  assert.equal(findModelSelection(groups, "missing-id"), null);
});

test("findBestVariant gracefully handles asymmetric variant matrices", () => {
  const groups = groupModels(parseDashLines(CURSOR_RAW_LINES));

  // gpt-5.4 has low (non-fast) and medium/high/xhigh (fast & non-fast), no low-fast
  const gpt54 = findModelSelection(groups, "gpt-5.4-low");
  assert.ok(gpt54);
  const toggledFast = findBestVariant(
    gpt54.model,
    { effort: "low", fast: true, thinking: false },
    "fast",
  );
  assert.equal(toggledFast.id, "gpt-5.4-medium-fast");

  const switchedToLow = findBestVariant(
    gpt54.model,
    { effort: "low", fast: true, thinking: false },
    "effort",
  );
  assert.equal(switchedToLow.id, "gpt-5.4-low");

  // claude-opus-5 only has max under thinking=true
  const opus5 = findModelSelection(groups, "claude-opus-5-high");
  assert.ok(opus5);
  const pickedMax = findBestVariant(
    opus5.model,
    { effort: "max", fast: false, thinking: false },
    "effort",
  );
  assert.equal(pickedMax.id, "claude-opus-5-thinking-max");
});

test("searchGroupedModels matches English, version numbers, IDs, and Chinese keywords", () => {
  const groups = groupModels(parseDashLines(CURSOR_RAW_LINES));

  const opusHits = searchGroupedModels(groups, "opus");
  assert.ok(opusHits.some((m) => m.model.key === "claude-opus-5-5"));

  const versionHits = searchGroupedModels(groups, "5.5");
  assert.ok(versionHits.some((m) => m.model.key === "claude-opus-5-5"));
  assert.ok(versionHits.some((m) => m.model.key === "gpt-5.5"));

  const lunaHits = searchGroupedModels(groups, "luna");
  assert.equal(lunaHits.length, 1);
  assert.equal(lunaHits[0]?.model.name, "GPT-5.6 Luna 1M");

  const googleZh = searchGroupedModels(groups, "谷歌");
  assert.ok(googleZh.length > 0);
  assert.ok(googleZh.every((m) => m.company === "Google"));

  const thinkingZh = searchGroupedModels(groups, "深度思考");
  assert.ok(thinkingZh.some((m) => m.model.key === "claude-opus-5"));
  assert.ok(thinkingZh.every((m) => m.model.hasThinkingToggle));
});
