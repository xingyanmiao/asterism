import assert from "node:assert/strict";
import test from "node:test";
import {
  envelopeExpiryKey,
  envelopeShards,
  shardRank,
  shatterLength,
  SHARD_DURATION,
} from "../src/constella-envelope-shards.ts";
import type { HUDEdge } from "../src/model.ts";

const lastShard = (edge: HUDEdge) =>
  envelopeShards(edge).reduce((a, b) => (b.delay > a.delay ? b : a));
const firstShard = (edge: HUDEdge) =>
  envelopeShards(edge).reduce((a, b) => (b.delay < a.delay ? b : a));

test("the side touching the HUD breaks last", () => {
  assert.equal(lastShard("left").column, 0);
  assert.equal(firstShard("left").column, 4);
  assert.equal(lastShard("right").column, 4);
  assert.equal(firstShard("right").column, 0);
  assert.equal(lastShard("top").row, 0);
  assert.equal(firstShard("top").row, 3);
  assert.equal(lastShard("bottom").row, 3);
  assert.equal(firstShard("bottom").row, 0);
});

test("rank grows toward the HUD", () => {
  assert.ok(shardRank("left", 4, 0) < shardRank("left", 0, 0));
  assert.ok(shardRank("right", 0, 0) < shardRank("right", 4, 0));
});

test("shards drift away from the HUD", () => {
  for (const shard of envelopeShards("left")) assert.ok(shard.dx > 0);
  for (const shard of envelopeShards("right")) assert.ok(shard.dx < 0);
});

test("shards cover the envelope and finish within the shatter length", () => {
  const shards = envelopeShards("left");
  assert.equal(shards.length, 20);
  for (const shard of shards)
    assert.ok(shard.delay + SHARD_DURATION <= shatterLength() + 1e-9);
});

test("a new message gives a new expiry key", () => {
  assert.notEqual(
    envelopeExpiryKey({ vendorKey: "codex", count: 1 }),
    envelopeExpiryKey({ vendorKey: "codex", count: 2 }),
  );
});
