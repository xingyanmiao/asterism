import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attachmentPath,
  isImage,
  parseAttachments,
  safeAttachmentName,
} from "../src/chat/attachments.ts";

test("parses only complete attachment lines with paths relative to the group", () => {
  const image = "files/附件/2026-12-02/白板 (2).png";
  const pdf = "files/报告.pdf";
  assert.deepEqual(
    parseAttachments(
      `你好\r\n\r\n这是结果\r\n⟦附件：${image}⟧\r\n⟦附件：${pdf}⟧`,
    ),
    [
      { text: "你好\n\n这是结果" },
      { path: image, original: `⟦附件：${image}⟧` },
      { path: pdf, original: `⟦附件：${pdf}⟧` },
    ],
  );
  for (const invalid of [
    "⟦附件：/tmp/a.txt⟧",
    "⟦附件：files/../../a.txt⟧",
    "⟦附件：files/./a.txt⟧",
    "⟦附件：files\\a.txt⟧",
    "⟦附件：files//a.txt⟧",
    "⟦附件：files/a.png⟧ 后缀",
    "引用 ⟦附件：files/a.png⟧",
    "⟦附件：files/a\u0000.png⟧",
    "⟦附件：files/a.png",
  ]) {
    assert.equal(attachmentPath(invalid), undefined, invalid);
    assert.deepEqual(parseAttachments(invalid), [{ text: invalid }]);
  }
  assert.equal(attachmentPath("⟦附件：群规则.md⟧"), "群规则.md");
  assert.deepEqual(parseAttachments(`⟦附件：${pdf}⟧`), [
    { path: pdf, original: `⟦附件：${pdf}⟧` },
  ]);
});

test("sanitizes separators, control characters, dots and attachment delimiters", () => {
  assert.equal(
    safeAttachmentName(" ../图\\片\u0000\u0085\n⟧.PNG "),
    "图片.PNG",
  );
  assert.equal(safeAttachmentName("notes...backup.txt"), "notes.backup.txt");
  assert.equal(safeAttachmentName(".."), "附件");
  assert.equal(safeAttachmentName(" /\u0000\\ "), "附件");
  assert.equal(safeAttachmentName("\u2028.hidden.txt"), "hidden.txt");
  const long = safeAttachmentName(`${"图".repeat(100)}.jpeg`);
  assert.ok(new TextEncoder().encode(long).length <= 180);
  assert.match(long, /^图+\.jpeg$/u);
});

test("classifies attachments by their final, case-insensitive image extension", () => {
  for (const name of [
    "截图.PNG",
    "x.jPeG",
    "x.webp",
    "x.gif",
    "x.avif",
    "x.heic",
    "x.svg",
  ])
    assert.equal(isImage(name), true, name);
  for (const name of ["PNG", "x.jpg.zip", "x.mp4", "x.png ", "x", "x.svgz"])
    assert.equal(isImage(name), false, name);
});
