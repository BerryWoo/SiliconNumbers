"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const core = require("../web/core.js");
const context = { XishuCore: core, tr: require("../web/i18n.js").tr };
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../web/model.js"), "utf8") +
    "\nglobalThis.model=XishuModel",
  context,
);
const model = context.model;
const number = (id, v) => ({ id, type: "num", value: String(v), label: "" });
const ref = (id, source) => ({ id, type: "ref", source, label: "" });
const op = (id, value) => ({ id, type: "op", value });
const row = (i, tokens) => ({
  id: "r" + i,
  resultId: "z" + i,
  resultLabel: "",
  resultLinked: false,
  tokens,
});
const state = {
  settings: { angle: "rad", decimals: 6, dark: false },
  rows: [row(0, [number("n0", 1)])],
  graphs: [],
};
for (let i = 1; i < 17; i++)
  state.rows.push(
    row(i, [
      ref("a" + i, "z" + (i - 1)),
      op("o" + i, "+"),
      ref("b" + i, "z" + (i - 1)),
    ]),
  );
let engine = core.index(state);
assert.equal(engine.result(state.rows.at(-1)).v, 65536);
assert.equal(engine.computations(), 17);
state.settings.dark = true;
engine = core.index(state, engine);
engine.result(state.rows.at(-1));
assert.equal(engine.computations(), 0);
state.rows[0].tokens[0].value = "2";
engine = core.index(state, engine);
assert.equal(engine.result(state.rows.at(-1)).v, 131072);
state.rows.push(
  row(18, [number("x", "2"), op("plus", "+"), ref("linked", "x")]),
);
engine = core.index(state, engine);
assert.equal(engine.result(state.rows.at(-1)).v, 4);
assert.equal(engine.sample({ x: 5 }).result(state.rows.at(-1)).v, 10);
assert.equal(engine.result(state.rows.at(-1)).v, 4);
const bad = row(19, [
  ref("link", "missing"),
  op("power", "^"),
  number("zero", 0),
]);
assert.equal(engine.result(bad).error, "来源已删除");
assert.equal(core.format(1000000000001, 6), "1000000000001");
assert.equal(core.format(0.1 + 0.2, 12), "0.3");
assert.equal(core.format(-0.00000001, 2), "0");
assert(!core.validNumber(""));
assert(!core.validNumber("1e9999"));
assert(!core.decimals(2.5));
assert(core.decimals(0));
assert(core.decimals(12));
const ws = { canvases: [{ name: "旧稿", id: "c", state }], activeId: "c" };
state.settings.decimals = 2.5;
const warnings = [];
model.validate(model.backup(ws), warnings);
assert.equal(state.settings.decimals, 2);
assert.equal(warnings.length, 1);
assert.equal(state.notes.length, 0);
state.rows.push(bad);
model.validate(model.backup(ws), warnings);
assert.match(warnings.at(-1), /第 19 行.+来源已删除/);
const all = {
  canvases: Array.from({ length: 1001 }, (_, i) => ({
    id: "c" + i,
    name: "画布",
    state: { rows: [], graphs: [], settings: state.settings },
  })),
  activeId: "c0",
};
model.validate(model.backup(all), warnings);
assert.equal(all.canvases.length, 1001);
assert.match(warnings.at(-1), /超过常规上限/);
console.log(
  "PASS · 数值、缓存失效、17 行共享引用、图表采样、断链与旧版备份恢复",
);
