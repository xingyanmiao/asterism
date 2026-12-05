import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("插件 follows 用量 in the main rail and opens with ⌘4", () => {
  const rail = readFileSync(
    new URL("../src/constella/icons/IconRail.tsx", import.meta.url),
    "utf8",
  );
  const mainWindow = readFileSync(
    new URL("../src/constella/MainWindow.tsx", import.meta.url),
    "utf8",
  );

  assert.deepEqual(
    [...rail.matchAll(/id: "(\w+)",/g)].map((match) => match[1]),
    ["chat", "extensions", "hud", "plugins", "settings", "profile"],
  );
  assert.match(
    rail,
    /id: "plugins",[^\n]*\n\s*label: "插件",\s*icon: [^\n]+\s*placement: "top",\s*shortcut: "⌘4"/,
  );
  assert.match(mainWindow, /case "4":\s*selectPage\("plugins"\);/);
});
