// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
// The same schema is used when migrating, importing and writing backups.
const XishuModel = (() => {
  const format = "youshu-workspace";
  const limits = { canvases: 1000, notes: 1000, guides: 100 };
  const backup = (workspace) => ({ format, version: 1, workspace });
  const validID = (id) =>
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const unique = (ids, id) => validID(id) && !ids.has(id) && ids.add(id);
  const coordinates = (obj) =>
    ["x", "y"].every((k) => obj[k] === undefined || Number.isFinite(obj[k]));
  function validate(data, warnings = []) {
    const ws = data?.workspace;
    if (
      data?.format !== format ||
      data.version !== 1 ||
      !Array.isArray(ws?.canvases) ||
      !ws.canvases.length
    )
      throw Error(tr("备份格式不正确"));
    if (ws.canvases.length > limits.canvases)
      warnings.push(tr("画布超过常规上限，已完整保留。可按画布单独导出"));
    const ids = new Set();
    for (const c of ws.canvases) {
      if (
        !c ||
        !unique(ids, c.id) ||
        typeof c.name !== "string" ||
        !c.name.trim() ||
        c.name.length > 100
      )
        throw Error(tr("画布数据不完整"));
      if (!Number.isSafeInteger(c.autoName) || c.autoName < 1)
        delete c.autoName;
      const st = c.state,
        settings = st?.settings;
      const fail = (message, row) => {
        throw Error(
          c.name + (row ? " · " + tr("第 {0} 行", row) : "") + " · " + message,
        );
      };
      if (
        !Array.isArray(st?.rows) ||
        !Array.isArray(st?.graphs) ||
        !["rad", "deg"].includes(settings?.angle) ||
        typeof settings.dark !== "boolean"
      )
        fail(tr("画布设置不正确"));
      if (!XishuCore.decimals(settings.decimals)) {
        const n = settings.decimals;
        if (!Number.isFinite(n) || n < 0 || n > 12) fail(tr("画布设置不正确"));
        settings.decimals = Math.trunc(n);
        warnings.push(
          c.name +
            " · " +
            tr("小数位 {0} 已按旧显示规则修复为 {1}", n, settings.decimals),
        );
      }
      const rows = new Set(),
        tokens = new Set();
      for (const [i, row] of st.rows.entries()) {
        if (
          !row ||
          !unique(rows, row.id) ||
          !unique(tokens, row.resultId) ||
          !Array.isArray(row.tokens) ||
          typeof row.resultLabel !== "string" ||
          typeof row.resultLinked !== "boolean" ||
          !coordinates(row)
        )
          fail(tr("算式数据不正确"), i + 1);
        for (const t of row.tokens) {
          if (
            !t ||
            !unique(tokens, t.id) ||
            !["op", "num", "ref"].includes(t.type)
          )
            fail(tr("数字数据不正确"), i + 1);
          if (t.type === "op") {
            if (!XishuCore.operators.has(t.value))
              fail(tr("未知运算符"), i + 1);
          } else if (
            typeof t.label !== "string" ||
            (t.type === "ref" && !validID(t.source))
          )
            fail(tr("引用或标签不正确"), i + 1);
          else if (t.type === "num" && typeof t.value !== "string")
            fail(tr("数字格式不正确"), i + 1);
          else if (t.type === "num" && !XishuCore.validNumber(t.value))
            warnings.push(
              c.name + " · " + tr("第 {0} 行含无效数字，请修复", i + 1),
            );
        }
      }
      if (st.guides === undefined) st.guides = [];
      if (st.notes === undefined) st.notes = [];
      const guides = new Set(),
        notes = new Set(),
        graphs = new Set();
      if (!Array.isArray(st.guides)) fail(tr("参考线数据不正确"));
      if (!Array.isArray(st.notes)) fail(tr("文本框数据不正确"));
      if (st.notes.length > limits.notes || st.guides.length > limits.guides)
        warnings.push(c.name + tr(" 对象数量超过上限，已完整保留"));
      for (const g of st.guides)
        if (!g || !unique(guides, g.id) || !Number.isFinite(g.x) || g.x < 0)
          fail(tr("参考线数据不正确"));
      for (const n of st.notes)
        if (
          !n ||
          !unique(notes, n.id) ||
          typeof n.text !== "string" ||
          n.text.length > 10000 ||
          (n.title !== undefined &&
            (typeof n.title !== "string" || n.title.length > 80)) ||
          !["x", "y"].every((k) => Number.isFinite(n[k]) && n[k] >= 0)
        )
          fail(tr("文本框数据不正确"));
      const engine = XishuCore.index(st);
      for (const g of st.graphs) {
        if (
          !g ||
          !coordinates(g) ||
          !unique(graphs, g.id) ||
          !rows.has(g.rowId) ||
          !validID(g.tokenId)
        )
          fail(tr("图表数据不正确"));
        for (const k of ["min", "max", "ymin", "ymax"]) {
          if (typeof g[k] === "string" && XishuCore.validNumber(g[k]))
            g[k] = Number(g[k]);
          if (!Number.isFinite(g[k])) fail(tr("图表范围不正确"));
        }
        if (g.min >= g.max || g.ymin >= g.ymax) fail(tr("图表范围不正确"));
        if (engine.items.get(g.tokenId)?.token?.type !== "num")
          warnings.push(c.name + tr(" · 图表来源已删除"));
      }
      for (const [i, r] of st.rows.entries()) {
        const out = engine.result(r);
        if (out.error)
          warnings.push(
            c.name + " · " + tr("第 {0} 行", i + 1) + " · " + tr(out.error),
          );
      }
      if (!rows.has(st.activeRow)) st.activeRow = null;
      if (
        !st.selected ||
        !tokens.has(st.selected.tokenId) ||
        engine.items.get(st.selected.tokenId).row.id !== st.selected.rowId
      )
        st.selected = null;
    }
    if (!ids.has(ws.activeId)) throw Error(tr("当前画布不存在"));
    return ws;
  }
  function snapshot(c) {
    const { activeRow, selected, ...content } = c.state;
    return {
      id: c.id,
      name: c.name,
      ...(c.autoName ? { autoName: c.autoName } : {}),
      state: { ...content, activeRow: null, selected: null },
    };
  }
  return { validate, backup, limits, snapshot };
})();
