// SPDX-License-Identifier: AGPL-3.0-only
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const messages = require("../web/messages.js");
const { tr, XishuLocale } = require("../web/i18n.js");
const slots = (text) => (text.match(/\{\d+\}/g) || []).sort();

for (const [key, row] of Object.entries(messages)) {
  assert.equal(row.length, 5, key);
  for (const value of row) {
    assert.ok(value.trim(), key);
    assert.deepEqual(slots(value), slots(key), key);
    // Labels also occur inside quoted title and aria-label attributes.
    assert.doesNotMatch(value, /[<>"]/, key);
  }
}

// Check the real call sites, including keys used only on error paths.
for (const name of [
  "app",
  "model",
  "storage",
  "plans",
  "assistant",
  "../pages/demo",
]) {
  const source = fs.readFileSync(__dirname + "/../web/" + name + ".js", "utf8");
  for (const [, literal] of source.matchAll(/\btr\(\s*("(?:\\.|[^"\\])*")/g)) {
    const key = JSON.parse(literal);
    assert.ok(Object.hasOwn(messages, key), name + ": " + key);
  }
}
assert.equal(XishuLocale.current(), "zh-CN");
assert.equal(tr("画布 {0}", "A{0}$&"), "画布 A{0}$&");
assert.equal(tr("not in catalog"), "not in catalog");
assert.equal(
  XishuLocale.serviceMessage("AI 服务返回错误（502）"),
  "AI 服务返回错误（502）",
);
console.log(
  "Six-language catalog, placeholders and fallback passed:",
  Object.keys(messages).length,
  "entries",
);
