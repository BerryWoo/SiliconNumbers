// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
// One engine per evaluation context. Axes and preview overlays never change the document.
const XishuCore = (() => {
  "use strict";
  const binary = ["+", "-", "×", "÷", "*", "/", "mod", "^"];
  const functions = [
    "sin",
    "cos",
    "tan",
    "asin",
    "acos",
    "atan",
    "sqrt",
    "ln",
    "log",
    "abs",
    "exp",
    "floor",
    "ceil",
  ];
  const operators = new Set([
    ...binary,
    ...functions,
    "(",
    ")",
    "π",
    "e",
    "!",
    "%",
  ]);
  const validNumber = (v) =>
    typeof v === "string" &&
    /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v) &&
    Number.isFinite(Number(v));
  const decimals = (v) => Number.isInteger(v) && v >= 0 && v <= 12;
  const formats = new Map();
  function format(value, digits) {
    if (!Number.isFinite(value)) return "错误";
    if (!decimals(digits)) digits = 6;
    if (!formats.has(digits))
      formats.set(
        digits,
        new Intl.NumberFormat("en-US", {
          useGrouping: false,
          maximumFractionDigits: digits,
        }),
      );
    const text = formats.get(digits).format(value);
    return text === "-0" ? "0" : text;
  }

  function calculate(tokens, valueOf, angle) {
    let i = 0;
    const unit = angle === "deg" ? Math.PI / 180 : 1;
    const fn = {
      sin: (x) => Math.sin(x * unit),
      cos: (x) => Math.cos(x * unit),
      tan: (x) => Math.tan(x * unit),
      asin: (x) => Math.asin(x) / unit,
      acos: (x) => Math.acos(x) / unit,
      atan: (x) => Math.atan(x) / unit,
      sqrt: Math.sqrt,
      ln: Math.log,
      log: Math.log10,
      abs: Math.abs,
      exp: Math.exp,
      floor: Math.floor,
      ceil: Math.ceil,
    };
    const fail = (error, incomplete = false) => {
      throw { error, position: i, incomplete };
    };
    const checked = (v, percent = false) => {
      if (!Number.isFinite(v)) fail("超出实数定义域或数值范围");
      return { v, percent };
    };
    const peek = () => (tokens[i]?.type === "op" ? tokens[i].value : undefined);
    function primary() {
      const t = tokens[i++];
      if (!t) fail("缺少操作数", true);
      if (t.type === "num" || t.type === "ref") {
        const result = valueOf(t);
        if (result.error) fail(result.error);
        return checked(result.v);
      }
      if (t.value === "π") return checked(Math.PI);
      if (t.value === "e") return checked(Math.E);
      if (t.value === "-") return checked(-primary().v);
      if (t.value === "+") return primary();
      if (t.value === "(") {
        const a = add();
        if (peek() !== ")") fail("缺少右括号", i === tokens.length);
        i++;
        return a;
      }
      if (functions.includes(t.value)) return checked(fn[t.value](primary().v));
      fail("缺少操作数或括号不匹配");
    }
    function power() {
      let a = primary();
      while (peek() === "%" || peek() === "!") {
        if (tokens[i++].value === "%") a = checked(a.v / 100, true);
        else {
          if (!Number.isInteger(a.v) || a.v < 0 || a.v > 170)
            fail("阶乘需要 0 到 170 的整数");
          let n = 1;
          for (let k = 2; k <= a.v; k++) n *= k;
          a = checked(n);
        }
      }
      if (peek() === "^") {
        i++;
        a = checked(Math.pow(a.v, power().v));
      }
      return a;
    }
    function mul() {
      let a = power();
      while (["×", "÷", "*", "/", "mod"].includes(peek())) {
        const o = tokens[i++].value,
          b = power();
        if (b.v === 0 && ["÷", "/", "mod"].includes(o)) fail("除数不能为零");
        a = checked(
          o === "×" || o === "*"
            ? a.v * b.v
            : o === "mod"
              ? a.v % b.v
              : a.v / b.v,
        );
      }
      return a;
    }
    function add() {
      let a = mul();
      while (peek() === "+" || peek() === "-") {
        const o = tokens[i++].value,
          b = mul(),
          v = b.percent ? a.v * b.v : b.v;
        a = checked(o === "+" ? a.v + v : a.v - v);
      }
      return a;
    }
    try {
      const answer = add();
      if (i !== tokens.length) fail("算式中有多余的数字或符号");
      return answer;
    } catch (e) {
      return {
        v: NaN,
        error: e.error || "算式嵌套过深",
        position: e.position || i,
        incomplete: !!e.incomplete,
      };
    }
  }

  // Retain only results whose inputs, angle and complete dependency chain are unchanged.
  const missingSource = "来源已删除";
  function index(state, previous = null) {
    const items = new Map(),
      rows = new Map(),
      dependents = new Map(),
      signatures = new Map(),
      dirty = new Set();
    const angle = state.settings.angle;
    for (const row of state.rows) {
      rows.set(row.id, row);
      items.set(row.resultId, { row, result: true });
      for (const token of row.tokens) items.set(token.id, { row, token });
      const sig = JSON.stringify([
        row.resultId,
        row.tokens.map((t) => [t.id, t.type, t.value, t.source]),
      ]);
      signatures.set(row.id, sig);
      if (angle !== previous?.angle || previous?.signatures.get(row.id) !== sig)
        dirty.add(row.id);
    }
    for (const row of state.rows)
      for (const t of row.tokens) {
        if (t.type !== "ref") continue;
        const source = items.get(t.source)?.row.id;
        if (!source || source !== previous?.items.get(t.source)?.row.id)
          dirty.add(row.id);
        if (!dependents.has(source)) dependents.set(source, new Set());
        dependents.get(source).add(row.id);
      }
    for (const id of dirty)
      for (const dep of dependents.get(id) || []) dirty.add(dep);
    const memo = new Map();
    if (previous)
      for (const [id, out] of previous.memo)
        if (rows.has(id) && !dirty.has(id)) memo.set(id, out);
    const base = { items, rows, angle, dependents, signatures, dirty, memo };
    const evaluate = context(base, {}, memo);
    return Object.assign(base, evaluate, {
      sample: (values) => context(base, values),
    });
  }
  function context(base, overrides, memo = new Map()) {
    const visiting = new Set();
    let count = 0;
    function value(t) {
      if (t.type === "ref") {
        const source = base.items.get(t.source);
        if (!source) return { error: missingSource, v: NaN };
        if (source.result) return result(source.row);
        if (source.token.type !== "num")
          return { error: "引用来源无效", v: NaN };
        t = source.token;
      }
      const v = Object.hasOwn(overrides, t.id)
        ? String(overrides[t.id])
        : t.value;
      return validNumber(v) ? { v: Number(v) } : { error: "无效数字", v: NaN };
    }
    function result(row) {
      if (!row) return { v: NaN, error: "缺少算式" };
      if (visiting.has(row.id)) return { v: NaN, error: "循环引用" };
      if (memo.has(row.id)) return memo.get(row.id);
      visiting.add(row.id);
      count++;
      try {
        const answer = {
          ...calculate(row.tokens, value, base.angle),
          rowId: row.id,
        };
        memo.set(row.id, answer);
        return answer;
      } finally {
        visiting.delete(row.id);
      }
    }
    return { result, value, computations: () => count };
  }
  return {
    missingSource,
    format,
    index,
    validNumber,
    operators,
    decimals,
    binary,
  };
})();
if (typeof module !== "undefined") module.exports = XishuCore;
