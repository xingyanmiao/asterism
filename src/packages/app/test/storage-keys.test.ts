import { test } from "node:test";
import assert from "node:assert/strict";
import { adoptEarlierKeys, storageKeys } from "../src/lib/storage-keys.ts";

function memory(entries: Record<string, string>): Storage {
  const values = new Map(Object.entries(entries));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

test("an earlier build's values move to the new keys", () => {
  const storage = memory({
    "constella.next.hidden-agent-cards": '["codex"]',
    "constella.next.hud-config.v3": "{}",
    "constella.next.unrelated": "kept",
    "agenthud.next.hidden-agent-cards": "upstream",
  });
  adoptEarlierKeys(storage);
  assert.equal(storage.getItem(storageKeys.hiddenAgentCards), '["codex"]');
  assert.equal(storage.getItem(storageKeys.hudConfig), "{}");
  assert.equal(storage.getItem("constella.next.hidden-agent-cards"), null);
  assert.equal(storage.getItem("constella.next.unrelated"), "kept");
  assert.equal(storage.getItem("agenthud.next.hidden-agent-cards"), "upstream");
});

test("a value already under the new key wins", () => {
  const storage = memory({
    [storageKeys.selectedScreen]: "new",
    "constella.next.selected-screen": "old",
  });
  adoptEarlierKeys(storage);
  assert.equal(storage.getItem(storageKeys.selectedScreen), "new");
  assert.equal(storage.getItem("constella.next.selected-screen"), null);
});
