// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
const XishuPlans = ({ row, num, op, ref, esc, displayOp, freeY, spacing }) => {
  const validNumber = XishuCore.validNumber;
  const allowed = new Set(["+", "-", "×", "÷", "*", "/", "(", ")", "^", "%"]);
  const copy = (value) => JSON.parse(JSON.stringify(value));
  function fingerprint(s, name) {
    const { angle, decimals } = s.settings;
    return JSON.stringify([
      s.rows,
      s.notes,
      s.guides,
      s.graphs,
      name,
      angle,
      decimals,
    ]);
  }
  function snapshot(s, canvasName) {
    const engine = XishuCore.index(s);
    const value = (out) => ({
      value: out.error ? tr("错误") : String(out.v),
      display: tr(XishuCore.format(out.v, s.settings.decimals)),
      error: out.error && tr(out.error),
    });
    const label = (id) => {
      const l = engine.items.get(id);
      return l?.result ? l.row.resultLabel : l?.token.label || "";
    };
    return {
      name: canvasName,
      settings: { angle: s.settings.angle, decimals: s.settings.decimals },
      selected: s.selected?.tokenId || null,
      rows: [...s.rows]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((r, i) => ({
          id: r.id,
          order: i + 1,
          standalone: !!r.standalone,
          result: {
            id: r.resultId,
            label: r.resultLabel,
            ...value(engine.result(r)),
          },
          tokens: r.tokens.map((t) =>
            t.type === "op"
              ? { type: "op", value: t.value }
              : t.type === "num"
                ? { id: t.id, type: "num", value: t.value, label: t.label }
                : {
                    id: t.id,
                    type: "ref",
                    source: t.source,
                    label: label(t.source),
                    ...value(engine.value(t)),
                  },
          ),
        })),
    };
  }
  function aiBuild(data, settings) {
    if (
      !["ready", "replace"].includes(data.status) ||
      !Array.isArray(data.rows) ||
      !data.rows.length ||
      data.rows.length > 40
    )
      throw Error(tr("AI 返回的算式不完整，请重试"));
    let ids = new Map(),
      built = [];
    for (const item of data.rows) {
      if (
        !item ||
        typeof item.id !== "string" ||
        !item.id ||
        ids.has(item.id) ||
        !Array.isArray(item.tokens) ||
        !item.tokens.length ||
        item.tokens.length > 120
      )
        throw Error(tr("AI 返回的算式格式有误"));
      let r = row([]);
      r.resultLabel = String(item.label || "").slice(0, 40);
      built.push(r);
      ids.set(item.id, r);
    }
    for (let i = 0; i < data.rows.length; i++)
      built[i].tokens = data.rows[i].tokens.map((t) => {
        if (!t || typeof t !== "object")
          throw Error(tr("AI 返回的算式格式有误"));
        if (t.type === "num") {
          if (
            typeof t.value !== "string" ||
            !validNumber(t.value) ||
            t.value.startsWith("-") ||
            t.value.length > 32
          )
            throw Error(tr("AI 返回的数字格式有误"));
          return num(t.value, String(t.label || "").slice(0, 40));
        }
        if (t.type === "op") {
          if (!allowed.has(t.value)) throw Error(tr("算式包含不支持的运算"));
          return op(t.value === "*" ? "×" : t.value === "/" ? "÷" : t.value);
        }
        if (t.type === "ref") {
          if (!ids.has(t.source)) throw Error(tr("算式引用有误"));
          return ref(ids.get(t.source).resultId);
        }
        throw Error(tr("算式包含未知内容"));
      });
    const engine = XishuCore.index({ rows: built, settings });
    for (const r of built) {
      const out = engine.result(r);
      if (out.error) throw Error(tr("算式无法计算 · ") + tr(out.error));
      for (const t of r.tokens)
        if (t.type === "ref")
          engine.items.get(t.source).row.resultLinked = true;
    }
    return built;
  }
  function formatRows(rows, s) {
    const engine = XishuCore.index(s),
      fmt = (n) => tr(XishuCore.format(n, s.settings.decimals));
    return rows
      .map(
        (r) =>
          "<div>" +
          r.tokens
            .map((t) =>
              t.type === "num"
                ? esc(t.label || "") + " " + esc(t.value)
                : t.type === "ref"
                  ? esc(fmt(engine.value(t).v))
                  : esc(displayOp(t.value)),
            )
            .join(" ") +
          " = <b>" +
          esc(fmt(engine.result(r).v)) +
          "</b> <small>" +
          esc(r.resultLabel) +
          "</small></div>",
      )
      .join("");
  }
  function aiEditPlan(data, snapshot) {
    if (
      !Array.isArray(data.changes) ||
      !data.changes.length ||
      data.changes.length > 40
    )
      throw Error(tr("AI 返回的修改不完整，请重新描述"));
    let used = new Set(),
      newIds = new Set(),
      existing = new Set(),
      renamed = false;
    for (const r of snapshot.rows) {
      if (!r.standalone) existing.add(r.result.id);
      for (const t of r.tokens) if (t.type === "num") existing.add(t.id);
    }
    return data.changes.map((c) => {
      if (!c || typeof c !== "object") throw Error(tr("修改格式有误"));
      if (c.type === "move_row") {
        let r = snapshot.rows.find((row) => row.id === c.row_id),
          target = snapshot.rows.find((row) => row.id === c.target_row_id);
        if (
          !r ||
          !["top", "bottom", "before", "after"].includes(c.placement) ||
          (["before", "after"].includes(c.placement) &&
            (!target || target.id === r.id))
        )
          throw Error(tr("要移动的算式或位置无效"));
        let label =
          r.result.label ||
          r.tokens
            .filter((t) => t.type !== "op")
            .map((t) => t.label)
            .filter(Boolean)
            .join("、") ||
          tr("未命名算式");
        let targetLabel =
          target?.result.label ||
          target?.tokens
            .filter((t) => t.type !== "op")
            .map((t) => t.label)
            .filter(Boolean)
            .join("、") ||
          tr("目标算式");
        return {
          type: "move_row",
          row_id: r.id,
          placement: c.placement,
          target_row_id: target?.id,
          label,
          order: r.order,
          targetLabel,
          targetOrder: target?.order,
        };
      }
      if (c.type === "rename_canvas") {
        if (
          renamed ||
          typeof c.name !== "string" ||
          !c.name.trim() ||
          c.name.trim().length > 40
        )
          throw Error(tr("画布名称必须为 1–40 个字符"));
        renamed = true;
        return {
          type: "rename_canvas",
          name: c.name.trim(),
          old: snapshot.name,
        };
      }
      if (c.type === "set") {
        if (
          typeof c.id !== "string" ||
          used.has(c.id) ||
          typeof c.value !== "string" ||
          c.value.length > 32 ||
          !validNumber(c.value)
        )
          throw Error(tr("修改的数字无效"));
        let r = snapshot.rows.find((row) =>
            row.tokens.some((t) => t.id === c.id && t.type === "num"),
          ),
          t = r?.tokens.find((t) => t.id === c.id);
        if (!t) throw Error(tr("要修改的数字不存在或不能直接修改"));
        used.add(c.id);
        return {
          type: "set",
          id: c.id,
          value: c.value,
          old: t.value,
          label: t.label || tr("未命名数字"),
          order: r.order,
        };
      }
      if (c.type === "append") {
        if (
          typeof c.row_id !== "string" ||
          typeof c.value !== "string" ||
          c.value.length > 32 ||
          !validNumber(c.value) ||
          c.value.startsWith("-") ||
          !["+", "-"].includes(c.op) ||
          typeof c.label !== "string" ||
          !c.label.trim() ||
          c.label.length > 40
        )
          throw Error(tr("新增项目格式有误"));
        let r = snapshot.rows.find((row) => row.id === c.row_id);
        if (!r || r.standalone || !r.tokens.length)
          throw Error(tr("找不到可添加项目的算式"));
        return {
          type: "append",
          row_id: c.row_id,
          value: c.value,
          op: c.op,
          label: c.label,
          order: r.order,
        };
      }
      if (c.type === "add_row") {
        if (
          typeof c.id !== "string" ||
          !c.id ||
          c.id.length > 80 ||
          newIds.has(c.id) ||
          typeof c.label !== "string" ||
          !c.label.trim() ||
          c.label.length > 40 ||
          !Array.isArray(c.tokens) ||
          !c.tokens.length ||
          c.tokens.length > 120
        )
          throw Error(tr("新增算式格式有误"));
        let tokens = c.tokens.map((t) => {
          if (!t || typeof t !== "object") throw Error(tr("新增算式格式有误"));
          if (t.type === "canvas_ref") {
            if (!existing.has(t.source))
              throw Error(tr("新增算式引用的画布数字不存在"));
            return { type: t.type, source: t.source };
          }
          if (t.type === "ref") {
            if (!newIds.has(t.source))
              throw Error(tr("新增算式引用无效或引用了后面的算式"));
            return { type: t.type, source: t.source };
          }
          if (t.type === "num") {
            if (
              typeof t.value !== "string" ||
              t.value.length > 32 ||
              t.value.startsWith("-") ||
              !validNumber(t.value) ||
              typeof t.label !== "string" ||
              t.label.length > 40
            )
              throw Error(tr("新增算式的数字有误"));
            return { type: t.type, value: t.value, label: t.label };
          }
          if (t.type === "op" && allowed.has(t.value))
            return { type: t.type, value: t.value };
          throw Error(tr("新增算式包含不支持的内容"));
        });
        newIds.add(c.id);
        return { type: "add_row", id: c.id, label: c.label, tokens };
      }
      throw Error(tr("暂不支持这类画布修改"));
    });
  }
  function aiMoveRow(change, state) {
    let ordered = [...state.rows].sort((a, b) => a.y - b.y || a.x - b.x),
      item = ordered.find((r) => r.id === change.row_id);
    if (!item) throw Error(tr("要移动的算式不存在"));
    let slots = ordered.map((r) => r.y);
    for (let i = 1; i < slots.length; i++)
      if (slots[i] <= slots[i - 1]) slots[i] = slots[i - 1] + spacing;
    ordered.splice(ordered.indexOf(item), 1);
    let index =
      change.placement === "top"
        ? 0
        : change.placement === "bottom"
          ? ordered.length
          : ordered.findIndex((r) => r.id === change.target_row_id);
    if (index < 0) throw Error(tr("目标算式不存在"));
    if (change.placement === "after") index++;
    ordered.splice(index, 0, item);
    const placed = { ...state, rows: [] };
    for (const [i, r] of ordered.entries()) {
      r.y = freeY(
        r.x,
        Math.max(slots[i], i ? ordered[i - 1].y + spacing : 0),
        placed,
      );
      placed.rows.push(r);
    }
  }
  function edit(data, base, source) {
    const changes = aiEditPlan(data, source);
    const state = copy(base),
      newRows = [],
      newIds = new Map();
    const originalRows = [...state.rows],
      before = XishuCore.index(state);
    const prior = originalRows.map((r) => before.result(r));
    let name,
      y = bottom(state);
    const locate = (id) =>
      before.items.get(id) || XishuCore.index(state).items.get(id);
    for (const c of changes) {
      if (c.type === "move_row") aiMoveRow(c, state);
      else if (c.type === "rename_canvas") name = c.name;
      else if (c.type === "set") locate(c.id).token.value = c.value;
      else if (c.type === "append") {
        let r = state.rows.find((r) => r.id === c.row_id);
        if (before.result(r).error)
          throw Object.assign(Error(tr("请先补全或修正目标算式，再追加项目")), {
            noRetry: true,
          });
        r.tokens.push(op(c.op), num(c.value, c.label));
      } else {
        let tokens = c.tokens.map((t) => {
          if (t.type === "num") return num(t.value, t.label);
          if (t.type === "op")
            return op(t.value === "*" ? "×" : t.value === "/" ? "÷" : t.value);
          let source = t.type === "ref" ? newIds.get(t.source) : t.source,
            l = locate(source);
          if (
            !l ||
            (!l.result && l.token.type !== "num") ||
            (l.result && l.row.standalone)
          )
            throw Error(tr("新增算式引用的数字不存在"));
          if (l.result) l.row.resultLinked = true;
          return ref(source);
        });
        let r = row(tokens);
        r.resultLabel = c.label;
        r.x = 30;
        r.y = freeY(30, y, state);
        y = r.y + spacing;
        state.rows.push(r);
        newRows.push(r);
        newIds.set(c.id, r.resultId);
      }
    }
    const after = XishuCore.index(state);
    const differences = [];
    const fmt = (n) => tr(XishuCore.format(n, state.settings.decimals));
    for (const [i, r] of originalRows.entries()) {
      const result = after.result(r);
      if (!prior[i].error && result.error)
        throw Error(tr("修改会导致算式无法计算"));
      if (!Object.is(prior[i].v, result.v)) {
        const line = source.rows.find((item) => item.id === r.id);
        differences.push(
          "<div>" +
            tr("第 {0} 条结果", line.order) +
            " · " +
            fmt(prior[i].v) +
            " → <b>" +
            fmt(result.v) +
            "</b></div>",
        );
      }
    }
    for (const r of newRows)
      if (after.result(r).error) throw Error(tr("新增算式无法计算"));
    let preview = changes
      .filter((c) => c.type !== "add_row")
      .map((c) =>
        c.type === "move_row"
          ? `<div>${tr("移动第 {0} 条「{1}」到{2}", c.order, esc(c.label), c.placement === "top" ? tr("最上方") : c.placement === "bottom" ? tr("最下方") : tr(c.placement === "before" ? "第 {0} 条「{1}」之前" : "第 {0} 条「{1}」之后", c.targetOrder, esc(c.targetLabel)))}</div>`
          : c.type === "rename_canvas"
            ? `<div>${tr("画布名称：")}${esc(c.old)} → <b>${esc(c.name)}</b></div>`
            : c.type === "set"
              ? `<div>${tr("第 {0} 条", c.order)} · ${esc(c.label)}：${esc(c.old)} → <b>${esc(c.value)}</b></div>`
              : `<div>${tr("第 {0} 条", c.order)} · ${c.op === "+" ? tr("增加") : tr("减去")} ${esc(c.label)}：<b>${esc(c.value)}</b></div>`,
      )
      .join("");
    preview += differences.join("") + formatRows(newRows, state);
    return { state, name, changes, preview };
  }
  function bottom(s) {
    return Math.max(
      30,
      ...s.rows.map((r) => r.y + spacing),
      ...s.graphs.map((g) => g.y + 290),
    );
  }
  function generate(data, base, replace = false) {
    const state = copy(base);
    const rows = aiBuild(data, state.settings);
    if (replace) {
      state.rows = [];
      state.graphs = [];
    }
    let y = bottom(state);
    for (const r of rows) {
      r.x = 30;
      r.y = freeY(r.x, y, state);
      y = r.y + spacing;
      state.rows.push(r);
    }
    state.activeRow = rows.at(-1).id;
    state.selected = null;
    return { state, preview: formatRows(rows, state) };
  }
  function supportsReplace(s) {
    return !s.rows.some((r) =>
      r.tokens.some((t) => t.type === "op" && !allowed.has(t.value)),
    );
  }
  function replacementPreview(base, preview) {
    return (
      '<div class="ai-replace-warning">' +
      tr(
        "将替换当前画布的 {0} 条算式和 {1} 个图表，可撤销。请核对以下内容。",
        base.rows.length,
        base.graphs.length,
      ) +
      "</div>" +
      (base.rows.length
        ? `<details><summary>${tr("查看原有算式")}</summary>` +
          formatRows(base.rows, base) +
          "</details>"
        : "") +
      `<div class="ai-replace-title">${tr("替换后的内容")}</div>` +
      preview
    );
  }
  return {
    edit,
    generate,
    snapshot,
    fingerprint,
    supportsReplace,
    replacementPreview,
  };
};
