import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultHUDConfig } from "../src/model.ts";
import {
  CRAYON_HUD,
  DEFAULT_HUD_SKIN,
  crayonGlowColors,
  crayonLevelFill,
  crayonLevelText,
  crayonStatusColor,
  isCrayonSkin,
  resolveHUDSkin,
} from "../src/skins/crayon/skin.ts";

test("resolveHUDSkin accepts valid values and trims/lowercases strings", () => {
  assert.equal(resolveHUDSkin("classic"), "classic");
  assert.equal(resolveHUDSkin("crayon"), "crayon");
  assert.equal(resolveHUDSkin(" CRAYON "), "crayon");
  assert.equal(resolveHUDSkin("Classic"), "classic");
});

test("resolveHUDSkin falls back to classic for missing or unknown values", () => {
  assert.equal(DEFAULT_HUD_SKIN, "classic");
  assert.equal(resolveHUDSkin(undefined), "classic");
  assert.equal(resolveHUDSkin(null), "classic");
  assert.equal(resolveHUDSkin(""), "classic");
  assert.equal(resolveHUDSkin("neon"), "classic");
  assert.equal(resolveHUDSkin(42), "classic");
  assert.equal(resolveHUDSkin(true), "classic");
  assert.equal(resolveHUDSkin({}), "classic");
});

test("isCrayonSkin works with raw skin values and HUDConfig-like objects", () => {
  assert.equal(isCrayonSkin("crayon"), true);
  assert.equal(isCrayonSkin("classic"), false);
  assert.equal(isCrayonSkin(undefined), false);
  assert.equal(isCrayonSkin({ skin: "crayon" }), true);
  assert.equal(isCrayonSkin({ skin: "classic" }), false);
  assert.equal(isCrayonSkin({ skin: "unknown" }), false);
  assert.equal(isCrayonSkin({}), false);
});

test("defaultHUDConfig defaults to classic skin", () => {
  assert.equal(defaultHUDConfig.skin, "classic");
});

test("crayon palette helpers use only red, green, and ink (no blue or yellow)", () => {
  assert.equal(crayonStatusColor("normal"), CRAYON_HUD.green);
  assert.equal(crayonStatusColor("warning"), CRAYON_HUD.red);
  assert.equal(crayonStatusColor("critical"), CRAYON_HUD.red);
  assert.equal(crayonStatusColor("stale"), CRAYON_HUD.muted);

  assert.equal(crayonLevelFill("ok"), CRAYON_HUD.green);
  assert.equal(crayonLevelFill("warning"), CRAYON_HUD.red);
  assert.equal(crayonLevelFill("critical"), CRAYON_HUD.red);

  assert.equal(crayonLevelText("ok"), CRAYON_HUD.greenDeep);
  assert.equal(crayonLevelText("warning"), CRAYON_HUD.redDeep);
  assert.equal(crayonLevelText("critical"), CRAYON_HUD.redDeep);

  assert.deepEqual(
    crayonGlowColors(["#3ddc84", "#ffd23f", "#ff453a", "#0a84ff"]),
    [CRAYON_HUD.green, CRAYON_HUD.red, CRAYON_HUD.red, CRAYON_HUD.black],
  );
});
