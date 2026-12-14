// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const num = (value, label = "") => ({
    id: uid(),
    type: "num",
    value: String(value),
    label,
  });
  const op = (value) => ({ id: uid(), type: "op", value });
  const ref = (source, label = "") => ({
    id: uid(),
    type: "ref",
    source,
    label,
  });
  const row = (tokens) => ({
    id: uid(),
    tokens,
    resultId: uid(),
    resultLabel: "",
    resultLinked: false,
  });
  function demo() {
    const a = row([num(96, "Lunch"), op("+"), num(20, "Tip"), op("%")]);
    a.resultLabel = "Total";
    a.resultLinked = true;
    const b = row([ref(a.resultId, "Total"), op("÷"), num(2)]);
    b.resultLabel = "Each";
    const c = row([ref(a.resultId, "Total"), op("÷"), num(3)]);
    c.resultLabel = "Each";
    const x = num(1, "x");
    const d = row([op("sin"), op("("), x, op(")")]);
    d.resultLabel = "sin(x)";
    return {
      rows: [a, b, c, d],
      graphs: [
        {
          id: uid(),
          rowId: d.id,
          tokenId: x.id,
          min: 0,
          max: 10,
          ymin: -1.5,
          ymax: 1.5,
        },
      ],
      settings: { angle: "rad", decimals: 6, dark: false },
      activeRow: a.id,
      selected: { rowId: a.id, tokenId: a.resultId },
    };
  }
  function fresh() {
    const id = uid();
    return {
      activeId: id,
      canvases: [{ id, name: "画布 1", autoName: 1, state: demo() }],
    };
  }
  let syncRemote = () => false;
  let lastNotice = ["saved"];
  function canvasTitle(c) {
    return c.autoName && c.name === "画布 " + c.autoName
      ? tr("画布 {0}", c.autoName)
      : c.name;
  }

  function notify(status, message = "", retryAllowed = true) {
    if (status !== "legacy") lastNotice = [status, message, retryAllowed];
    const badge = $(".rail-bottom");
    if (badge) {
      badge.textContent = {
        saving: tr("正在保存…"),
        saved: tr("已保存于此设备"),
        failed: tr("未保存"),
        conflict: tr("版本冲突"),
        legacy: tr("检测到旧版写入"),
      }[status];
      badge.dataset.status = status;
    }
    const banner = $("#storage-notice");
    if (!banner) return;
    if (status === "legacy") {
      $("#legacy-alert").hidden = false;
      return;
    }
    banner.hidden = !["failed", "conflict"].includes(status);
    if (banner.hidden) return;
    banner.querySelector("span").textContent =
      status === "conflict"
        ? tr("版本冲突 · ") +
          tr("其他标签页已修改画布。可先导出本页副本，再载入最新版本。")
        : tr("未保存 · ") + message;
    $("#retry-save").hidden = !retryAllowed || status === "conflict";
  }
  function mount(workspace, store, warnings = []) {
    let sliderDraft = null;
    const histories = new Map(),
      conversations = new Map();
    let importing = false;

    let activeCanvas =
      workspace.canvases.find((c) => c.id === workspace.activeId) ||
      workspace.canvases[0];
    workspace.activeId = activeCanvas.id;
    let state = activeCanvas.state;
    let history = [],
      redoHistory = [],
      pointerDrag = null,
      suppressClick = false,
      labelMode = false,
      draft = null,
      inlineEdit = null,
      contextVisible = false,
      contextMenu = null,
      canvasListTarget = null,
      canvasDialogId = null,
      noteMode = false,
      noteEditor = null,
      selectedNoteId = null,
      guideMode = false,
      guideDrag = null;
    let selectedRows = new Set(),
      marqueeDrag = null;
    function normalizePositions() {
      if (!Array.isArray(state.guides)) state.guides = [];
      if (!Array.isArray(state.notes)) state.notes = [];
      state.rows.forEach((r, i) => {
        if (!Number.isFinite(r.x)) r.x = 30;
        if (!Number.isFinite(r.y)) r.y = 30 + i * ROW_SPACING;
      });
      state.graphs.forEach((g, i) => {
        if (!Number.isFinite(g.x)) g.x = 350;
        if (!Number.isFinite(g.y)) g.y = 315 + i * 220;
      });
    }

    function save(canvas = activeCanvas, deletes = [], preference) {
      activeCanvas.state = state;
      workspace.activeId = activeCanvas.id;
      return store.write(
        {
          writes: canvas ? [XishuModel.snapshot(canvas)] : [],
          deletes,
          preference,
          activeId: activeCanvas.id,
        },
        workspace,
      );
    }
    function commit() {
      normalizePositions();
      activeCanvas.state = state;
      save();
      render();
    }
    function leaveCanvas(removing = false) {
      if (aiBusy) stopAI();
      if (!removing) {
        histories.set(activeCanvas.id, { history, redoHistory });
        conversations.set(activeCanvas.id, {
          messages: aiConversation,
          text: $("#ai-text")?.value || "",
        });
      }
    }
    function enterCanvas() {
      const saved = histories.get(activeCanvas.id);
      history = saved?.history || [];
      redoHistory = saved?.redoHistory || [];
      const conversation = conversations.get(activeCanvas.id);
      aiConversation = conversation?.messages || [];
      if ($("#ai-text")) $("#ai-text").value = conversation?.text || "";
      if ($("#ai-panel")?.hidden === false) aiRender();
      rememberView();
    }
    function rememberView() {
      try {
        sessionStorage.setItem("xishu-active", activeCanvas.id);
      } catch {}
    }
    function canDelete(sources, deleted = new Set()) {
      const links = state.rows.filter(
        (r) =>
          !deleted.has(r.id) &&
          r.tokens.some((t) => t.type === "ref" && sources.has(t.source)),
      );
      const graphs = state.graphs.filter(
        (g) => sources.has(g.tokenId) || deleted.has(g.rowId),
      ).length;
      if (!links.length && !graphs) return true;
      const message = tr(
        "删除会使 {0} 条算式失去来源，并移除 {1} 张图表。可撤销或重新连接来源。",
        links.length,
        graphs,
      );
      if (typeof window.confirm !== "function") return true;
      return window.confirm(message + tr("继续删除吗？"));
    }
    function reconnect() {
      const target = selected();
      if (target?.token?.type !== "ref") return;
      const candidates = [];
      for (const [id, l] of index().items) {
        if (
          l.result
            ? !l.row.standalone && !rowDependsOn(l.row.id, target.row.id)
            : l.token.type === "num"
        )
          candidates.push([
            id,
            tr("第 {0} 行", state.rows.indexOf(l.row) + 1) +
              " · " +
              (labelValue(id) || "") +
              " " +
              (l.result ? fmt(evaluate(l.row)) : l.token.value),
          ]);
      }
      if (!candidates.length) {
        toast(tr("请先添加可引用的数字"));
        return;
      }
      dialog(
        `<h2>${tr("重新选择来源")}</h2><select id="source-choice">` +
          candidates
            .map(
              ([id, text]) =>
                '<option value="' + id + '">' + esc(text) + "</option>",
            )
            .join("") +
          `</select><button class="primary" id="restore-link">${tr("确认")}</button>`,
      );
      $("#restore-link").onclick = () => {
        checkpoint();
        target.token.source = $("#source-choice").value;
        close();
        commit();
      };
    }
    function referenceText(t) {
      const result = index().value(t);
      return result.error === XishuCore.missingSource
        ? tr("来源已删除")
        : fmt(result.v);
    }
    function resultHint(row) {
      const result = index().result(row);
      return result.error
        ? (result.incomplete ? tr("待补全 · ") : "") +
            tr(result.error) +
            tr("（第 {0} 项）", result.position)
        : tr("选择结果继续计算；拖动创建链接");
    }
    function patchChildren(root, items, html) {
      if (!root.children) {
        root.innerHTML = items.map(html).join("");
        return;
      }
      const nodes = new Map(
        Array.from(root.children, (node) => [node._key, node]),
      );
      let pos = 0;
      for (const item of items) {
        const text = html(item);
        if (!text) continue;
        let node = nodes.get(item.id);
        if (
          !node ||
          node._markup !== text ||
          node.querySelector("input.inline-number,input.label-input")
        ) {
          const tmp = document.createElement("template");
          tmp.innerHTML = text;
          const replacement = tmp.content.firstElementChild;
          replacement._key = item.id;
          replacement._markup = text;
          node?.remove();
          node = replacement;
        }
        if (root.children[pos] !== node)
          root.insertBefore(node, root.children[pos] || null);
        nodes.delete(item.id);
        pos++;
      }
      for (const node of nodes.values()) node.remove();
    }
    const charts = new Map();
    function renderGraphs() {
      const current = new Set(state.graphs.map((g) => g.id));
      for (const id of charts.keys()) if (!current.has(id)) charts.delete(id);
      patchChildren($("#graphs"), state.graphs, (g) => {
        const sig = JSON.stringify([g, index().rows.get(g.rowId)?.resultLabel]);
        const old = charts.get(g.id);
        if (old?.sig === sig && !index().dirty.has(g.rowId)) return old.html;
        const html = graphHTML(g);
        charts.set(g.id, { sig, html });
        return html;
      });
    }
    function freeY(x, y, canvas = state, skip = null) {
      const areas = [];
      for (const r of canvas.rows)
        if (r !== skip)
          areas.push([
            r.x,
            r.y,
            Math.max(
              240,
              document.querySelector('[data-row="' + r.id + '"]')
                ?.offsetWidth || 0,
            ),
            ROW_SPACING,
          ]);
      for (const g of canvas.graphs) areas.push([g.x, g.y, 360, 290]);
      for (const n of canvas.notes || [])
        areas.push([
          n.x,
          n.y,
          320,
          Math.max(
            ROW_SPACING,
            (document.querySelector('[data-note="' + n.id + '"]')
              ?.offsetHeight || 100) + 30,
          ),
        ]);
      for (const [left, top, width, height] of areas.sort(
        (a, b) => a[1] - b[1],
      )) {
        if (
          x < left + width &&
          x + 300 > left &&
          y < top + height &&
          y + ROW_SPACING > top
        )
          y = top + height;
      }
      return y;
    }
    let linkFrame;
    function scheduleLinks() {
      if (typeof requestAnimationFrame === "undefined") return drawLinks();
      if (!linkFrame)
        linkFrame = requestAnimationFrame(() => {
          linkFrame = 0;
          drawLinks();
        });
    }

    function renderCanvasList() {
      let list = $("#canvas-list");
      list.innerHTML = workspace.canvases
        .map(
          (c, i) =>
            `<button class="canvas-item ${c.id === activeCanvas.id ? "active" : ""}" data-canvas="${c.id}" ${c.id === activeCanvas.id ? 'aria-current="page"' : ""}><span class="canvas-item-icon">▦</span><span class="canvas-item-name">${esc(canvasTitle(c))}</span><span class="canvas-item-index">${String(i + 1).padStart(2, "0")}</span></button>`,
        )
        .join("");
      $("#canvas-count").textContent = String(
        workspace.canvases.length,
      ).padStart(2, "0");
      $("#canvas-title").textContent = canvasTitle(activeCanvas);
      let labels = document.querySelector('[data-action="labels"]');
      if (labels) {
        labels.textContent = labelMode ? tr("完成标签编辑") : tr("标签编辑");
        labels.setAttribute("aria-pressed", String(labelMode));
        labels.classList.toggle("active", labelMode);
      }
    }
    function createCanvas() {
      if (workspace.canvases.length >= XishuModel.limits.canvases) {
        toast(tr("画布已达上限，请先备份或拆分"));
        return;
      }
      setGuideMode(false);
      noteEditor?.finish();
      setNoteMode(false);
      selectedNoteId = null;
      if (draft && !draft.commit()) {
        draft.querySelector("input").focus();
        return;
      }
      leaveCanvas();
      let id = uid(),
        settings = { ...state.settings },
        n = 1;
      while (
        workspace.canvases.some(
          (c) => c.name === "画布 " + n || canvasTitle(c) === tr("画布 {0}", n),
        )
      )
        n++;
      activeCanvas = {
        id,
        name: "画布 " + n,
        autoName: n,
        state: {
          rows: [],
          graphs: [],
          settings,
          activeRow: null,
          selected: null,
        },
      };
      workspace.canvases.push(activeCanvas);
      workspace.activeId = id;
      state = activeCanvas.state;
      clearRowSelection();
      history = [];
      redoHistory = [];
      labelMode = false;
      contextVisible = false;
      enterCanvas();
      commit();
    }
    function switchCanvas(id) {
      setGuideMode(false);
      noteEditor?.finish();
      setNoteMode(false);
      selectedNoteId = null;
      if (draft && !draft.commit()) {
        draft.querySelector("input").focus();
        return;
      }
      if (id === activeCanvas.id) return;
      let next = workspace.canvases.find((c) => c.id === id);
      if (!next) return;
      leaveCanvas();
      activeCanvas = next;
      state = next.state;
      clearRowSelection();
      workspace.activeId = id;
      history = [];
      redoHistory = [];
      labelMode = false;
      contextVisible = false;
      draft?.remove();
      draft = null;
      enterCanvas();
      render();
    }
    function historyEntry(includeName = false) {
      return JSON.stringify(
        includeName
          ? {
              __canvasHistory: 1,
              state,
              name: activeCanvas.name,
              autoName: activeCanvas.autoName,
            }
          : state,
      );
    }
    let checkpointBefore = null,
      heldEdit = null,
      mergingKey = false;
    // Browser key auto-repeat is one undo step. Other actions end the group.
    function keyboardEdit(event, action) {
      const before = checkpointBefore;
      mergingKey =
        !!event.repeat &&
        heldEdit?.key === event.key &&
        heldEdit.history === history &&
        heldEdit.checkpoint === before &&
        heldEdit.state === state;
      try {
        action();
        if (!mergingKey)
          heldEdit =
            checkpointBefore && checkpointBefore !== before
              ? { key: event.key, checkpoint: checkpointBefore, history, state }
              : null;
      } finally {
        mergingKey = false;
      }
    }
    function checkpoint(includeName = false) {
      if (mergingKey) return;
      checkpointBefore = {
        redo: redoHistory,
        dropped: history.length >= 60 ? history.shift() : null,
      };
      redoHistory = [];
      history.push(historyEntry(includeName));
    }
    function cancelCheckpoint(restore = false) {
      if (mergingKey) return;
      const previous = history.pop();
      if (previous && restore) state = JSON.parse(previous);
      if (checkpointBefore?.dropped) history.unshift(checkpointBefore.dropped);
      redoHistory = checkpointBefore?.redo || [];
      checkpointBefore = null;
    }
    function restoreHistory(from, to, message) {
      if (pointerDrag || marqueeDrag) return;
      if (guideDrag) {
        finishGuideDrag(true);
        return;
      }
      noteEditor?.finish();
      setNoteMode(false);
      selectedNoteId = null;
      if (!from.length) {
        toast(
          message === tr("已撤销")
            ? tr("没有可撤销的操作")
            : tr("没有可重做的操作"),
        );
        return;
      }
      let saved = JSON.parse(from.pop()),
        named = saved?.__canvasHistory === 1;
      to.push(historyEntry(named));
      if (named) {
        state = saved.state;
        activeCanvas.name = saved.name;
        if (saved.autoName) activeCanvas.autoName = saved.autoName;
        else delete activeCanvas.autoName;
      } else state = saved;
      commit();
      toast(message);
    }
    function undo() {
      restoreHistory(history, redoHistory, tr("已撤销"));
    }
    function redo() {
      restoreHistory(redoHistory, history, tr("已重做"));
    }
    let engine = null,
      indexedState = null,
      overlay = {},
      frameEngine = null;
    const fmt = (n) =>
      Number.isFinite(n)
        ? XishuCore.format(n, state.settings.decimals)
        : tr("错误");
    function index() {
      if (frameEngine) return frameEngine;
      return XishuCore.index(state);
    }
    function locate(id) {
      return index().items.get(id) || null;
    }
    function evaluate(r, overrides) {
      const source = index(),
        values = overrides || overlay;
      return (
        Object.keys(values).length ? source.sample(values) : source
      ).result(r).v;
    }
    function tokenValue(t) {
      return index().value(t).v;
    }
    function withEngine(run) {
      const before = frameEngine;
      if (!before) frameEngine = XishuCore.index(state);
      try {
        return run();
      } finally {
        frameEngine = before;
      }
    }

    function esc(s) {
      return String(s ?? "").replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
    }
    function displayOp(s) {
      return (
        {
          sqrt: "√",
          asin: "sin⁻¹",
          acos: "cos⁻¹",
          atan: "tan⁻¹",
          "^": "^",
          mod: "mod",
        }[s] || s
      );
    }
    function labelOwner(id) {
      let seen = new Set(),
        l = locate(id);
      while (
        l &&
        !l.result &&
        l.token.type === "ref" &&
        !seen.has(l.token.id)
      ) {
        seen.add(l.token.id);
        let next = locate(l.token.source);
        if (!next) break;
        l = next;
      }
      return l;
    }
    function labelValue(id) {
      let l = labelOwner(id);
      return l ? (l.result ? l.row.resultLabel : l.token.label) || "" : "";
    }
    function updateLabel(id, value) {
      let l = labelOwner(id);
      if (!l || (!l.result && l.token.type === "op")) return;
      if (l.result) l.row.resultLabel = value;
      else l.token.label = value;
    }
    function syncLabelInputs(id, value, source) {
      let owner = labelOwner(id);
      if (!owner) return;
      let ownerId = owner.result ? owner.row.resultId : owner.token.id;
      document
        .querySelectorAll("#surface input[data-label-token]")
        .forEach((input) => {
          if (input === source) return;
          let other = labelOwner(input.dataset.labelToken);
          if (
            other &&
            (other.result ? other.row.resultId : other.token.id) === ownerId
          )
            input.value = value;
        });
    }
    function labelHTML(id, value) {
      value = labelValue(id);
      let linked = referenceColors.has(sourceId(id)),
        style = referenceStyle(id);
      return labelMode
        ? `<input class="token-label label-input ${linked ? "reference-label" : ""}" ${style} data-label-token="${id}" value="${esc(value || "")}" placeholder="${tr("添加标签")}" aria-label="${tr("编辑数字标签")}" maxlength="40">`
        : `<span class="token-label ${linked ? "reference-label" : ""}" ${style}>${esc(value || "")}</span>`;
    }
    const referencePalette = [
      ["#4269b1", "#9dbbff"],
      ["#a34e82", "#f1a5d0"],
      ["#267f68", "#8ed8bd"],
      ["#aa5a35", "#f3b390"],
      ["#7458a5", "#cbb4f3"],
      ["#95711f", "#e7ce76"],
      ["#307f93", "#89d6e6"],
      ["#b2474a", "#ffaaaa"],
      ["#668131", "#c3dd80"],
      ["#a14f9e", "#e5a3e1"],
      ["#397d80", "#8fd3cc"],
      ["#95634e", "#deb19c"],
    ];
    let referenceColors = new Map();
    function sourceId(id) {
      let l = labelOwner(id);
      return l ? (l.result ? l.row.resultId : l.token.id) : id;
    }
    function assignReferenceColors() {
      let sources = new Set();
      for (const r of state.rows)
        for (const t of r.tokens)
          if (t.type === "ref") {
            let id = sourceId(t.source);
            sources.add(id);
          }
      referenceColors = new Map(
        [...sources].map((id, index) => {
          let colors = referencePalette[index];
          if (!colors) {
            let hue = Math.round((index * 137.508 + 215) % 360);
            colors = [`hsl(${hue} 60% 38%)`, `hsl(${hue} 75% 75%)`];
          }
          return [id, colors];
        }),
      );
    }
    function referenceStyle(id) {
      let colors = referenceColors.get(sourceId(id));
      return colors
        ? `style="--ref-light:${colors[0]};--ref-dark:${colors[1]}"`
        : "";
    }
    function syncAiSendHint() {
      let hint = $("#ai-key-hint");
      if (hint)
        hint.textContent =
          workspace.aiEnterToSend === true
            ? tr("Enter 发送 · Shift / Ctrl + Enter 换行")
            : tr("Ctrl / ⌘ + Enter 发送 · Enter 换行");
    }
    function render() {
      normalizePositions();
      document.body.classList.toggle("dark", !!state.settings.dark);
      engine = XishuCore.index(state, indexedState === state ? engine : null);
      indexedState = state;
      frameEngine = engine;
      try {
        renderScene();
      } finally {
        frameEngine = null;
      }
    }
    function renderScene() {
      syncAiSendHint();
      assignReferenceColors();
      renderCanvasList();
      if (state.activeRow || state.selected) selectedRows.clear();
      else if (selectedRows.size) {
        selectedRows = new Set(
          state.rows
            .filter((row) => selectedRows.has(row.id))
            .map((row) => row.id),
        );
      }
      patchChildren($("#rows"), state.rows, (r) => {
        let selected = state.selected?.rowId === r.id;
        return `<div class="calc-row ${selected ? "row-active" : ""} ${selectedRows.has(r.id) ? "row-multi-selected" : ""} ${r.standalone ? "standalone" : ""}" data-row="${r.id}" style="left:${r.x}px;top:${r.y}px"><span class="drag" data-move-row="${r.id}" title="${tr("拖动移动算式，双击整理")}">⠿</span>${r.tokens.map((t) => `<span class="token-wrap">${t.type === "op" ? '<span class="token-label"></span>' : labelHTML(t.id, t.label)}<button class="token ${t.type} ${referenceColors.has(sourceId(t.id)) ? "reference-source" : ""} ${state.selected?.tokenId === t.id ? "selected" : ""}" ${referenceStyle(t.id)} data-token="${t.id}" title="${t.type === "num" ? tr("双击原位编辑，拖动移动数字") : t.type === "ref" ? tr("拖动移动链接数字") : tr("拖动移动运算符")}">${esc(t.type === "num" ? t.value : t.type === "ref" ? referenceText(t) : displayOp(t.value))}</button></span>`).join("")}${r.standalone ? "" : `<span class="token-wrap"><span class="token-label"></span><span class="token equals" data-move-row="${r.id}" title="${tr("拖动等号移动整条算式")}">=</span></span><span class="token-wrap">${labelHTML(r.resultId, r.resultLabel)}<button class="token result ${r.resultLinked ? "linked" : ""} ${referenceColors.has(sourceId(r.resultId)) ? "reference-source" : ""} ${state.selected?.tokenId === r.resultId ? "selected" : ""}" ${referenceStyle(r.resultId)} data-token="${r.resultId}" title="${esc(resultHint(r))}">${fmt(evaluate(r))}</button></span>`}</div>`;
      });
      renderGraphs();
      renderNotes();
      renderGuides();
      sizeSurface();
      drawLinks();
      renderInfo();
    }
    function renderInfo() {
      let tools = $("#context-tools");
      if (!contextVisible || !contextMenu) {
        tools.innerHTML = "";
        tools.style.display = "none";
        return;
      }
      let r = state.rows.find((row) => row.id === contextMenu.rowId),
        l = contextMenu.tokenId && locate(contextMenu.tokenId);
      if (contextMenu.group) {
        if (selectedRows.size < 2) {
          dismissContext();
          return;
        }
        tools.innerHTML = `<button role="menuitem" class="context-danger" data-context-delete-selection>${tr("删除所选 {0} 条算式", selectedRows.size)}</button>`;
      } else if (contextMenu.noteId) {
        tools.innerHTML = `<button role="menuitem" data-note-edit="${contextMenu.noteId}">${tr("编辑文本框")}</button><button role="menuitem" class="context-danger" data-note-delete="${contextMenu.noteId}">${tr("删除文本框")}</button>`;
      } else if (contextMenu.canvas) {
        tools.innerHTML = `<button role="menuitem" data-action="insert-note" data-note-x="${contextMenu.x}" data-note-y="${contextMenu.y}">${tr("插入文本框")}</button><span class="context-separator"></span><button role="menuitem" data-action="labels">${labelMode ? tr("完成标签编辑") : tr("标签编辑")}</button><button role="menuitem" data-action="rename-canvas">${tr("重命名画布")}</button><button role="menuitem" data-action="new-canvas">${tr("新建画布")}</button><span class="context-separator"></span><button role="menuitem" data-action="undo" ${history.length ? "" : "disabled"}>${tr("撤销")}</button><button role="menuitem" data-action="redo" ${redoHistory.length ? "" : "disabled"}>${tr("重做")}</button><span class="context-separator"></span><button role="menuitem" class="context-danger" data-action="clear-all">${tr("清空画布")}</button>`;
      } else if (!r) {
        contextVisible = false;
        tools.style.display = "none";
        return;
      }
      if (!contextMenu.canvas && !contextMenu.noteId && !contextMenu.group) {
        let numeric = l && (l.result || l.token.type !== "op");
        tools.innerHTML = `${numeric ? `<button role="menuitem" data-action="label-one">${labelValue(contextMenu.tokenId) ? tr("编辑标签") : tr("添加标签")}</button>${!l.result && l.token.type === "num" ? `<button role="menuitem" data-action="slider">${tr("滑块")}</button><button role="menuitem" data-action="graph">${tr("绘制曲线")}</button>` : ""}${l.token?.type === "ref" && !locate(l.token.source) ? `<button role="menuitem" data-action="reconnect">${tr("重新选择来源")}</button>` : ""}${l.result || l.token?.type === "num" ? `<button role="menuitem" data-action="link">${tr("链接到新算式")}</button>` : ""}<button role="menuitem" data-action="copy">${tr("复制数字")}</button><span class="context-separator"></span>` : ""}${l && !l.result ? `<button role="menuitem" class="context-danger" data-context-token-delete="${l.token.id}">${l.token.type === "op" ? tr("删除运算符") : tr("删除数字")}</button>` : ""}${!l ? `<button role="menuitem" class="context-danger" data-context-delete="${r.id}">${tr("删除算式")}</button>` : ""}`;
      }
      tools.style.display = "flex";
      let canvas = $("#canvas"),
        left = canvas.scrollLeft || 0,
        top = canvas.scrollTop || 0,
        w = canvas.clientWidth || 1000,
        h = canvas.clientHeight || 600;
      tools.style.left =
        Math.max(
          left + 4,
          Math.min(contextMenu.x, left + w - tools.offsetWidth - 4),
        ) + "px";
      tools.style.top =
        Math.max(
          top + 4,
          Math.min(contextMenu.y, top + h - tools.offsetHeight - 4),
        ) + "px";
      tools.style.display = "flex";
    }
    function dismissContext() {
      contextVisible = false;
      contextMenu = null;
      renderInfo();
    }
    function renderGuides() {
      const layer = $("#layout-guides"),
        button = document.querySelector('[data-action="guides"]');
      layer.hidden = !guideMode;
      $("#guide-edit-hint").hidden = !guideMode;
      $("#canvas").classList.toggle("editing-guides", guideMode);
      if (button) {
        button.textContent = guideMode ? tr("完成参考线编辑") : tr("参考线");
        button.setAttribute("aria-pressed", String(guideMode));
      }
      layer.innerHTML = guideMode
        ? [...(state.guides || [])]
            .sort((a, b) => a.x - b.x)
            .map(
              (guide, index) =>
                `<div class="layout-guide" data-guide-id="${guide.id}" style="left:${guide.x - 9}px"><button class="guide-hit" data-move-guide="${guide.id}" aria-label="${tr("拖动参考线")} ${index + 1}" title="${tr("左右拖动调整参考线")}"></button><div class="guide-controls"><button class="guide-grip" data-move-guide="${guide.id}" title="${tr("左右拖动调整参考线")}"><span aria-hidden="true">↔</span> ${tr("参考线")} ${index + 1}</button><button class="guide-delete" data-guide-delete="${guide.id}" aria-label="${tr("删除参考线")} ${index + 1}" title="${tr("删除参考线")}">×</button></div></div>`,
            )
            .join("")
        : "";
    }
    function setGuideMode(enabled) {
      if (enabled) {
        if (draft && !draft.commit()) return;
        noteEditor?.finish();
        setNoteMode(false);
        clearRowSelection();
        labelMode = false;
        selectedNoteId = null;
        state.selected = null;
        state.activeRow = null;
        dismissContext();
      } else if (guideDrag) finishGuideDrag(true);
      guideMode = enabled;
      if (enabled) render();
      else renderGuides();
    }
    function addGuide(x) {
      x = Math.max(1, Math.round(x));
      if (state.guides.length >= XishuModel.limits.guides) {
        toast(tr("每张画布最多添加 100 条参考线"));
        return;
      }
      if (state.guides.some((guide) => Math.abs(guide.x - x) < 12)) {
        toast(tr("此处已有参考线，可拖动调整位置"));
        return;
      }
      checkpoint();
      state.guides.push({ id: uid(), x });
      save();
      sizeSurface();
      renderGuides();
    }
    function deleteGuide(id) {
      if (!guideMode || !state.guides.some((guide) => guide.id === id)) return;
      checkpoint();
      state.guides = state.guides.filter((guide) => guide.id !== id);
      save();
      sizeSurface();
      renderGuides();
    }
    function guideColumn(x) {
      let left = 0,
        right = Infinity;
      for (const guide of state.guides || []) {
        if (guide.x <= x) left = Math.max(left, guide.x);
        else right = Math.min(right, guide.x);
      }
      return { left, right, start: Math.min(left + LEFT_ROW, right - 1) };
    }
    function finishGuideDrag(cancel = false) {
      const drag = guideDrag;
      guideDrag = null;
      if (!drag?.moved) return;
      if (cancel) {
        cancelCheckpoint(true);
      }
      suppressClick = true;
      if (cancel) render();
      else commit();
      setTimeout(() => (suppressClick = false), 0);
    }
    // Notes are independent canvas objects; they never participate in calculations.
    function noteTitle(note) {
      return note.title ?? tr("说明");
    }
    function noteHTML(note) {
      return `<article class="text-note ${selectedNoteId === note.id ? "note-selected" : ""}" data-note="${note.id}" tabindex="0" aria-label="${tr("说明文本框")}" style="left:${note.x}px;top:${note.y}px"><span class="drag note-drag" data-move-note="${note.id}" title="${tr("拖动移动文本框，双击对齐上一项")}" aria-label="${tr("移动文本框，双击自动排列")}">⠿</span><div class="note-title" title="${tr("双击编辑标题和正文")}">${esc(noteTitle(note))}</div><div class="note-content" title="${tr("双击编辑标题和正文")}">${esc(note.text)}</div></article>`;
    }
    function renderNotes() {
      if (state.activeRow || state.selected) selectedNoteId = null;
      if (!state.notes.some((n) => n.id === selectedNoteId))
        selectedNoteId = null;
      $("#notes").innerHTML = state.notes.map(noteHTML).join("");
    }
    function setNoteMode(enabled) {
      if (enabled) {
        setGuideMode(false);
        clearRowSelection();
      }
      noteMode = enabled;
      renderNoteButton();
      $("#canvas").classList.toggle("placing-note", enabled);
    }
    function renderNoteButton() {
      const button = document.querySelector(
        '.sheet-head [data-action="insert-note"]',
      );
      button?.setAttribute("aria-pressed", String(noteMode));
      if (button)
        button.textContent = noteMode
          ? tr("点击空白处放置…")
          : tr("插入文本框");
    }
    function selectNote(id) {
      clearRowSelection();
      selectedNoteId = id;
      state.selected = null;
      state.activeRow = null;
      document
        .querySelectorAll("[data-note]")
        .forEach((el) =>
          el.classList.toggle("note-selected", el.dataset.note === id),
        );
      document
        .querySelectorAll("[data-token].selected")
        .forEach((el) => el.classList.remove("selected"));
      document
        .querySelectorAll(".calc-row.row-active")
        .forEach((el) => el.classList.remove("row-active", "note-selected"));
      drawLinks();
    }
    function editNote(id, position, focusTitle = false) {
      setGuideMode(false);
      if (!id && state.notes.length >= XishuModel.limits.notes) {
        toast(tr("文本框数量已达上限"));
        return;
      }
      if (draft && !draft.commit()) return;
      noteEditor?.finish();
      setNoteMode(false);
      dismissContext();
      const existing = id && state.notes.find((n) => n.id === id);
      if (id && !existing) return;
      const note = existing || {
        id: uid(),
        title: tr("说明"),
        text: "",
        x: Math.max(0, Math.round(position.x)),
        y: Math.max(0, Math.round(position.y)),
      };
      if (!existing)
        $("#notes").insertAdjacentHTML("beforeend", noteHTML(note));
      selectNote(note.id);
      const wrap = document.querySelector(`[data-note="${note.id}"]`);
      wrap.classList.add("note-editing");
      wrap.innerHTML = `<span class="drag note-drag" aria-hidden="true">⠿</span><input class="note-title note-title-input" aria-label="${tr("说明标题")}" placeholder="${tr("添加标题")}" maxlength="80"><textarea class="note-input" aria-label="${tr("说明正文")}" placeholder="${tr("在这里输入说明…")}" maxlength="10000"></textarea><div class="note-tools"><button data-note-finish>${tr("完成")}</button><button data-note-cancel>${tr("取消")}</button></div><div class="note-edit-hint">${tr("Enter 换行 · Ctrl / ⌘ + Enter 完成")}</div>`;
      const input = wrap.querySelector("textarea"),
        titleInput = wrap.querySelector(".note-title-input");
      input.value = note.text;
      titleInput.value = noteTitle(note);
      const editor = {
        wrap,
        finish(commit = true) {
          if (noteEditor !== editor) return;
          noteEditor = null;
          const text = input.value,
            title = titleInput.value,
            hasContent = !!(
              text.trim() ||
              (title.trim() && (existing || title !== tr("说明")))
            );
          if (
            commit &&
            (text !== note.text || title !== noteTitle(note)) &&
            (existing || hasContent)
          ) {
            checkpoint();
            if (hasContent) {
              note.text = text;
              note.title = title;
              if (!existing) state.notes.push(note);
            } else state.notes = state.notes.filter((n) => n.id !== note.id);
            save();
          }
          const saved = state.notes.find((n) => n.id === note.id);
          if (saved) wrap.outerHTML = noteHTML(saved);
          else {
            wrap.remove();
            selectedNoteId = null;
          }
          sizeSurface();
        },
      };
      noteEditor = editor;
      const resize = () => {
        input.style.height = "auto";
        input.style.height = input.scrollHeight + "px";
        sizeSurface();
      };
      input.addEventListener("input", resize);
      for (const field of [input, titleInput])
        field.addEventListener("keydown", (e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (
            e.key === "Escape" ||
            (e.key === "Enter" && (e.ctrlKey || e.metaKey))
          ) {
            e.preventDefault();
            e.stopPropagation();
            editor.finish(e.key !== "Escape");
            document
              .querySelector(`[data-note="${note.id}"]`)
              ?.focus({ preventScroll: true });
          } else if (e.key === "Enter" && field === titleInput) {
            e.preventDefault();
            input.focus();
          }
        });
      wrap
        .querySelector("[data-note-finish]")
        .addEventListener("click", () => editor.finish());
      wrap
        .querySelector("[data-note-cancel]")
        .addEventListener("click", () => editor.finish(false));
      wrap.addEventListener("focusout", (e) => {
        if (!wrap.contains(e.relatedTarget)) editor.finish();
      });
      resize();
      (focusTitle ? titleInput : input).focus({ preventScroll: true });
    }
    function deleteNote(id) {
      noteEditor?.finish();
      if (!state.notes.some((n) => n.id === id)) return;
      checkpoint();
      state.notes = state.notes.filter((n) => n.id !== id);
      selectedNoteId = null;
      dismissContext();
      commit();
    }
    function deleteToken(id, selectNext = false) {
      let l = locate(id);
      if (!l || l.result) return;
      if (!canDelete(new Set([id]))) return;
      checkpoint();
      let index = l.row.tokens.findIndex((t) => t.id === id);
      l.row.tokens.splice(index, 1);
      state.graphs = state.graphs.filter((g) => g.tokenId !== id);
      if (state.selected?.tokenId === id) {
        let next = selectNext ? l.row.tokens[index] : null;
        state.selected = next ? { rowId: l.row.id, tokenId: next.id } : null;
      }
      dismissContext();
      commit();
      if (selectNext && state.selected)
        document
          .querySelector(`[data-token="${state.selected.tokenId}"]`)
          ?.focus?.({ preventScroll: true });
    }
    function backspaceSelected() {
      let l = selected();
      if (!l || l.result) return;
      if (l.token.type === "op") {
        deleteToken(l.token.id);
        return;
      }
      if (l.token.type === "ref") {
        toast(tr("引用的值由来源决定，请编辑来源数字"));
        return;
      }
      let value = l.token.value.slice(0, -1);
      while (value && !validNumber(value)) value = value.slice(0, -1);
      if (!value) {
        deleteToken(l.token.id);
        return;
      }
      checkpoint();
      l.token.value = value;
      commit();
    }
    function deleteRows(ids) {
      if (!state.rows.some((row) => ids.has(row.id))) return;
      const sources = new Set(
        state.rows
          .filter((r) => ids.has(r.id))
          .flatMap((r) => [r.resultId, ...r.tokens.map((t) => t.id)]),
      );
      if (!canDelete(sources, ids)) return;
      checkpoint();
      state.rows = state.rows.filter((row) => !ids.has(row.id));
      state.graphs = state.graphs.filter(
        (graph) => !ids.has(graph.rowId) && !sources.has(graph.tokenId),
      );
      if (ids.has(state.selected?.rowId)) state.selected = null;
      if (ids.has(state.activeRow)) state.activeRow = null;
      dismissContext();
      commit();
    }
    function deleteRow(id) {
      deleteRows(new Set([id]));
    }
    function sizeSurface() {
      let w = 1000,
        h = 650;
      for (const r of state.rows) {
        w = Math.max(w, r.x + 600);
        h = Math.max(h, r.y + 180);
      }
      for (const g of state.graphs) {
        w = Math.max(w, g.x + 400);
        h = Math.max(h, g.y + 290);
      }
      for (const el of document.querySelectorAll(".text-note")) {
        w = Math.max(w, el.offsetLeft + el.offsetWidth + 60);
        h = Math.max(h, el.offsetTop + el.offsetHeight + 60);
      }
      for (const guide of state.guides || []) w = Math.max(w, guide.x + 120);
      $("#surface").style.width = w + "px";
      $("#surface").style.height = h + "px";
    }
    function drawLinks() {
      if (!state.selected?.tokenId) {
        $("#links").innerHTML = "";
        return;
      }
      return withEngine(drawIndexedLinks);
    }
    function drawIndexedLinks() {
      const svg = $("#links"),
        surface = $("#surface");
      if (!surface.getBoundingClientRect) return;
      let base = surface.getBoundingClientRect();
      let lines = [],
        selectedId = state.selected?.tokenId,
        selectedSource = selectedId && sourceId(selectedId);
      for (const r of state.rows)
        for (const t of r.tokens) {
          if (
            t.type !== "ref" ||
            !selectedSource ||
            sourceId(t.source) !== selectedSource
          )
            continue;
          let from = document.querySelector(`[data-token="${t.source}"]`),
            to = document.querySelector(`[data-token="${t.id}"]`);
          if (!from || !to) continue;
          let a = from.getBoundingClientRect(),
            b = to.getBoundingClientRect();
          let x1 = a.left + a.width / 2 - base.left,
            y1 = a.bottom - base.top,
            x2 = b.left + b.width / 2 - base.left,
            y2 = b.top - base.top;
          let bend = (y2 - y1) * 0.5;
          let color = referenceColors.get(sourceId(t.source));
          lines.push(
            `<path style="stroke:${color ? color[state.settings.dark ? 1 : 0] : "#8ba6c4"}" d="M${x1} ${y1} C${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}"/>`,
          );
        }
      svg.innerHTML = lines.join("");
    }
    const LEFT_ROW = 30,
      LEFT_SINGLE = 58,
      TOP_ROW = 30,
      SNAP_DISTANCE = 22,
      ROW_SPACING = 105;
    function snapLeft(x, standalone) {
      let start = standalone ? LEFT_SINGLE : LEFT_ROW;
      return x <= start + SNAP_DISTANCE ? start : Math.max(0, Math.round(x));
    }
    function dropLinked(sourceId, x, y) {
      let l = locate(sourceId);
      if (!l) return null;
      let target = l.token?.type === "ref" ? l.token.source : sourceId;
      let label = l.result ? l.row.resultLabel : l.token?.label || "";
      if (l.result) l.row.resultLinked = true;
      let r = newRow([ref(target, label)], { x: snapLeft(x, true), y });
      r.standalone = true;
      state.selected = { rowId: r.id, tokenId: r.tokens[0].id };
      return r;
    }
    function rowDependsOn(rowId, targetId, seen = new Set()) {
      if (rowId === targetId) return true;
      if (seen.has(rowId)) return false;
      seen.add(rowId);
      let r = state.rows.find((item) => item.id === rowId);
      if (!r) return false;
      return r.tokens.some((t) => {
        if (t.type !== "ref") return false;
        let source = locate(t.source);
        return !!source?.result && rowDependsOn(source.row.id, targetId, seen);
      });
    }
    function insertLinked(sourceId, rowId, index) {
      let source = locate(sourceId),
        dest = state.rows.find((r) => r.id === rowId);
      if (!source || !dest) return false;
      let target =
          source.token?.type === "ref" ? source.token.source : sourceId,
        actual = locate(target);
      if (!actual || (actual.result && rowDependsOn(actual.row.id, dest.id)))
        return false;
      let label = source.result
        ? source.row.resultLabel
        : source.token?.label || "";
      let item = ref(target, label);
      dest.tokens.splice(
        Math.max(0, Math.min(index, dest.tokens.length)),
        0,
        item,
      );
      dest.standalone = false;
      if (actual.result) actual.row.resultLinked = true;
      state.activeRow = dest.id;
      state.selected = { rowId: dest.id, tokenId: item.id };
      return true;
    }
    function moveData(sourceId, rowId, index, position) {
      let source = locate(sourceId);
      if (!source || source.result) return false;
      let from = source.row,
        dest = rowId && state.rows.find((r) => r.id === rowId);
      if (rowId && !dest) return false;
      if (dest && source.token.type === "ref") {
        let actual = locate(source.token.source);
        if (actual?.result && rowDependsOn(actual.row.id, dest.id))
          return false;
      }
      let oldIndex = from.tokens.indexOf(source.token);
      if (dest === from && oldIndex < index) index--;
      from.tokens.splice(oldIndex, 1);
      if (!dest) {
        let standalone = source.token.type !== "op";
        dest = newRow([], {
          x: snapLeft(position.x, standalone),
          y: position.y,
        });
        dest.standalone = standalone;
        index = 0;
      } else dest.standalone = false;
      dest.tokens.splice(
        Math.max(0, Math.min(index, dest.tokens.length)),
        0,
        source.token,
      );
      for (const graph of state.graphs)
        if (graph.tokenId === sourceId && graph.rowId === from.id)
          graph.rowId = dest.id;
      if (from !== dest && from.standalone && !from.tokens.length)
        state.rows = state.rows.filter((r) => r !== from);
      state.activeRow = dest.id;
      state.selected = { rowId: dest.id, tokenId: sourceId };
      return true;
    }
    function insertionAt(x, y) {
      let element = document.elementFromPoint?.(x, y),
        rowEl = element?.closest("[data-row]");
      if (!rowEl) return null;
      let r = state.rows.find((row) => row.id === rowEl.dataset.row);
      if (!r) return null;
      let tokens = Array.from(rowEl.querySelectorAll("[data-token]")).filter(
        (el) => el.dataset.token !== r.resultId,
      );
      let index = tokens.findIndex(
        (el) =>
          x <
          el.getBoundingClientRect().left +
            el.getBoundingClientRect().width / 2,
      );
      if (index < 0) index = tokens.length;
      let bounds = rowEl.getBoundingClientRect(),
        anchor = tokens[index] || tokens.at(-1),
        rect = anchor?.getBoundingClientRect();
      return {
        rowId: r.id,
        index,
        left: rect
          ? index < tokens.length
            ? rect.left
            : rect.right
          : bounds.left + 20,
        top: rect ? rect.top : bounds.top,
        height: rect ? rect.height : bounds.height,
      };
    }
    function clearInsertMarker(d) {
      d.marker?.remove();
      d.marker = null;
    }
    function previousRow(row, y = row.y) {
      return (
        state.rows
          .filter((r) => r !== row && !r.standalone && r.y < y)
          .sort((a, b) => b.y - a.y || a.x - b.x)[0] || null
      );
    }
    function canvasLayoutItems(includeStandalone = false) {
      return [
        ...state.rows
          .filter((row) => includeStandalone || !row.standalone)
          .map((item) => ({ kind: "row", item })),
        ...state.notes.map((item) => ({ kind: "note", item })),
      ];
    }
    function canvasItemHeight({ kind, item }) {
      return (
        document.querySelector(`[data-${kind}="${item.id}"]`)?.offsetHeight || 0
      );
    }
    function alignCanvasItem(kind, id) {
      const items = canvasLayoutItems();
      const current = items.find(
        (entry) => entry.kind === kind && entry.item.id === id,
      )?.item;
      if (!current) return;
      const column = guideColumn(current.x),
        hasGuides = !!state.guides?.length;
      const previous = items
        .filter(
          (entry) =>
            entry.item !== current &&
            entry.item.y < current.y &&
            (!hasGuides || guideColumn(entry.item.x).left === column.left),
        )
        .sort((a, b) => b.item.y - a.item.y || a.item.x - b.item.x)[0];
      let x = hasGuides ? column.start : LEFT_ROW,
        y = TOP_ROW;
      if (previous) {
        if (!hasGuides) x = previous.item.x;
        y =
          previous.item.y +
          Math.max(ROW_SPACING, canvasItemHeight(previous) + 30);
      }
      if (current.x === x && current.y === y) return;
      checkpoint();
      current.x = x;
      current.y = y;
      dismissContext();
      commit();
    }
    function alignSelectedRows() {
      const columns = new Map(),
        hasGuides = !!state.guides?.length,
        positions = [];
      for (const entry of canvasLayoutItems(true)) {
        const column = guideColumn(entry.item.x);
        if (!columns.has(column.left))
          columns.set(column.left, { column, selected: [], fixed: [] });
        const group = columns.get(column.left);
        const list =
          entry.kind === "row" && selectedRows.has(entry.item.id)
            ? group.selected
            : group.fixed;
        list.push({ ...entry, height: canvasItemHeight(entry) });
      }
      const byPosition = (a, b) => a.item.y - b.item.y || a.item.x - b.item.x;
      for (const { column, selected, fixed } of columns.values()) {
        if (!selected.length) continue;
        selected.sort(byPosition);
        fixed.sort(byPosition);
        const previous = fixed.findLast(
          (entry) =>
            entry.item.y < selected[0].item.y && !entry.item.standalone,
        );
        let left = hasGuides ? column.start : previous?.item.x ?? LEFT_ROW;
        let y = previous
          ? previous.item.y + Math.max(ROW_SPACING, previous.height + 30)
          : TOP_ROW;
        let index = 0;
        for (const { item, height } of selected) {
          // Leave room for stationary rows and notes in the same column.
          while (
            index < fixed.length &&
            fixed[index].item.y < y + height + 30
          ) {
            const obstacle = fixed[index++];
            y = Math.max(
              y,
              obstacle.item.y + Math.max(ROW_SPACING, obstacle.height + 30),
            );
            if (
              !hasGuides &&
              item === selected[0].item &&
              !obstacle.item.standalone
            )
              left = obstacle.item.x;
          }
          const x = Math.min(
            column.right - 1,
            left + (item.standalone ? LEFT_SINGLE - LEFT_ROW : 0),
          );
          if (item.x !== x || item.y !== y) positions.push({ item, x, y });
          y += Math.max(ROW_SPACING, height + 30);
        }
      }
      if (!positions.length) return;
      checkpoint();
      for (const { item, x, y } of positions) {
        item.x = x;
        item.y = y;
      }
      dismissContext();
      commit();
    }
    function alignRow(id) {
      if (selectedRows.size > 1 && selectedRows.has(id)) alignSelectedRows();
      else alignCanvasItem("row", id);
    }
    function moveObject(kind, id, x, y) {
      const obj =
        kind === "note"
          ? state.notes.find((n) => n.id === id)
          : kind === "graph"
            ? state.graphs.find((g) => g.id === id)
            : state.rows.find((r) => r.id === id);
      if (!obj) return;
      if (kind === "row") {
        let previous = !obj.standalone && previousRow(obj, y);
        obj.x =
          previous && Math.abs(x - previous.x) <= SNAP_DISTANCE
            ? previous.x
            : snapLeft(x, !!obj.standalone);
      } else obj.x = Math.max(0, Math.round(x));
      obj.y = Math.max(0, Math.round(y));
      return obj;
    }
    function graphHTML(g) {
      let r = state.rows.find((r) => r.id === g.rowId);
      if (!r || locate(g.tokenId)?.token?.type !== "num") return "";
      let w = 300,
        h = 150,
        p = 15;
      let min = Number(g.min),
        max = Number(g.max),
        ymin = Number(g.ymin),
        ymax = Number(g.ymax);
      let paths = [],
        path = "";
      for (let i = 0; i <= 220; i++) {
        let x = min + ((max - min) * i) / 220,
          y = index()
            .sample({ ...overlay, [g.tokenId]: x })
            .result(r).v;
        let px = p + ((w - 2 * p) * i) / 220,
          py = h - p - ((y - ymin) / (ymax - ymin)) * (h - 2 * p);
        if (!Number.isFinite(y) || py < -h || py > 2 * h) {
          if (path) paths.push(path);
          path = "";
          continue;
        }
        path += (path ? " L" : "M") + px.toFixed(1) + " " + py.toFixed(1);
      }
      if (path) paths.push(path);
      let zx = p + ((0 - min) / (max - min)) * (w - 2 * p),
        zy = h - p - ((0 - ymin) / (ymax - ymin)) * (h - 2 * p);
      return `<div class="graph-card" style="left:${g.x}px;top:${g.y}px"><div class="graph-head" data-move-graph="${g.id}" title="${tr("拖动图表")}"><span><span class="graph-grip" aria-hidden="true"></span>${tr("曲线图 ·")} ${esc(r.resultLabel || tr("算式"))}</span><button data-graph-delete="${g.id}" title="${tr("删除图表")}">×</button></div><svg viewBox="0 0 ${w} ${h}" aria-label="${tr("计算结果曲线图")}"><defs><clipPath id="clip${g.id}"><rect x="${p}" y="${p}" width="${w - 2 * p}" height="${h - 2 * p}"/></clipPath></defs><rect x="${p}" y="${p}" width="${w - 2 * p}" height="${h - 2 * p}" fill="#fafbf9" stroke="#edf0eb"/><path d="M ${p} ${Math.max(p, Math.min(h - p, zy))} H ${w - p} M ${Math.max(p, Math.min(w - p, zx))} ${p} V ${h - p}" stroke="#c8d0c6" stroke-width="1"/><g clip-path="url(#clip${g.id})">${paths.map((d) => `<path d="${d}" fill="none" stroke="#487FE5" stroke-width="2"/>`).join("")}</g></svg><div class="graph-controls">x <input type="number" data-graph="${g.id}" data-field="min" value="${g.min}"> ${tr("至")} <input type="number" data-graph="${g.id}" data-field="max" value="${g.max}"> y <input type="number" data-graph="${g.id}" data-field="ymin" value="${g.ymin}"> ${tr("至")} <input type="number" data-graph="${g.id}" data-field="ymax" value="${g.ymax}"></div></div>`;
    }
    function newRow(tokens = [], position) {
      let r = row(tokens);
      let active = state.rows.find((x) => x.id === state.activeRow);
      r.x = position?.x ?? (active ? active.x : 30);
      r.y = position?.y ?? (active ? active.y + ROW_SPACING : 30);
      if (!position) {
        r.y = freeY(r.x, r.y);
      }
      state.rows.push(r);
      state.activeRow = r.id;
      state.selected = null;
      return r;
    }
    function addKey(k) {
      if (["back", "clear", "="].includes(k) && !state.activeRow) return;
      checkpoint();
      let sel = state.selected && locate(state.selected.tokenId),
        r = state.rows.find((x) => x.id === state.activeRow);
      if (sel && !sel.result && /^[0-9.]$/.test(k)) {
        let t = sel.token;
        if (t.type === "ref") {
          cancelCheckpoint();
          toast(tr("引用的值由来源决定，请编辑来源数字"));
          return;
        }
        if (t.type === "num") {
          let next = t.value + k;
          if ((k === "." && t.value.includes(".")) || !validNumber(next)) {
            cancelCheckpoint();
            return;
          }
          t.value = next;
        } else {
          let item = num(k === "." ? "0." : k),
            index = sel.row.tokens.indexOf(t);
          sel.row.tokens.splice(index + 1, 0, item);
          state.selected = { rowId: sel.row.id, tokenId: item.id };
        }
        commit();
        return;
      }
      if (sel && !sel.result && ["+", "-", "×", "÷", "^", "mod"].includes(k)) {
        let item = op(k),
          index = sel.row.tokens.indexOf(sel.token);
        sel.row.tokens.splice(index + 1, 0, item);
        if (sel.row.standalone) {
          sel.row.standalone = false;
          if (sel.row.x === LEFT_SINGLE) sel.row.x = LEFT_ROW;
        }
        state.selected = { rowId: sel.row.id, tokenId: item.id };
        commit();
        return;
      }
      if (!r) r = newRow();
      if (sel?.row.standalone && ["+", "-", "×", "÷", "^", "mod"].includes(k)) {
        r = sel.row;
        if (r.x === LEFT_SINGLE) r.x = LEFT_ROW;
        r.standalone = false;
        state.selected = null;
      } else if (sel?.result && ["+", "-", "×", "÷", "^", "mod"].includes(k)) {
        sel.row.resultLinked = true;
        r = newRow([ref(sel.row.resultId, sel.row.resultLabel)]);
        state.selected = null;
      } else if (sel?.result && k !== "=" && k !== "back" && k !== "clear") {
        r = newRow();
        state.selected = null;
      }
      if (k === "=") {
        if (!r.tokens.length) {
          cancelCheckpoint();
          return;
        }
        let balance = r.tokens.reduce(
          (n, t) => n + (t.value === "(" ? 1 : t.value === ")" ? -1 : 0),
          0,
        );
        if (balance <= 0) {
          cancelCheckpoint();
          selectToken(r.resultId);
          return;
        }
        while (balance-- > 0) r.tokens.push(op(")"));
        state.selected = { rowId: r.id, tokenId: r.resultId };
      } else if (k === "clear") {
        const ids = new Set(r.tokens.map((t) => t.id));
        if (!ids.size || !canDelete(new Set([...ids, r.resultId]))) {
          cancelCheckpoint();
          return;
        }
        state.graphs = state.graphs.filter(
          (g) => !ids.has(g.tokenId) && g.rowId !== r.id,
        );
        r.tokens = [];
        state.selected = null;
      } else if (k === "back") {
        const last = r.tokens.at(-1);
        if (!last) {
          cancelCheckpoint();
          return;
        }
        if (last.type === "num" && validNumber(last.value.slice(0, -1)))
          last.value = last.value.slice(0, -1);
        else {
          if (!canDelete(new Set([last.id]))) {
            cancelCheckpoint();
            return;
          }
          r.tokens.pop();
          state.graphs = state.graphs.filter((g) => g.tokenId !== last.id);
        }
        state.selected = null;
      } else if (/^[0-9.]$/.test(k)) {
        let last = r.tokens.at(-1);
        if (last?.type === "num" && !last.label) {
          if (!validNumber(last.value + k)) {
            cancelCheckpoint();
            return;
          }
          last.value += k;
        } else r.tokens.push(num(k === "." ? "0." : k));
        state.selected = null;
      } else if (
        [
          "sin",
          "cos",
          "tan",
          "asin",
          "acos",
          "atan",
          "sqrt",
          "ln",
          "log",
          "exp",
          "abs",
          "floor",
          "ceil",
        ].includes(k)
      ) {
        r.tokens.push(op(k), op("("));
        state.selected = null;
      } else {
        r.tokens.push(op(k));
        state.selected = null;
      }
      commit();
    }
    function dialog(html) {
      $("#modal-content").innerHTML =
        `<button class="close" data-action="close" aria-label="${tr("关闭")}">×</button>${html}`;
      $("#modal").classList.remove("hidden");
    }
    function close() {
      if ($("#modal").contains?.(document.activeElement))
        document.activeElement.blur();
      if (sliderDraft) {
        const done = sliderDraft;
        sliderDraft = null;
        done(true);
      }
      $("#modal").classList.add("hidden");
    }
    let toastTimer;
    function toast(s) {
      let t = $("#toast");
      t.textContent = s;
      t.classList.add("show");
      if (typeof clearTimeout === "function") clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove("show"), 2700);
    }
    function selected() {
      return state.selected && locate(state.selected.tokenId);
    }
    function edit(mode) {
      let l = selected();
      if (!l || l.result || l.token.type !== "num") return;
      let t = l.token,
        v = Number(t.value),
        min = Math.min(0, v * 2),
        max = Math.max(10, v * 2);
      if (min === max) max = min + 10;
      dialog(
        `<h2>${mode === "slider" ? tr("用滑块探索") : tr("编辑数字")}</h2><p>${tr("改变这个数字，所有相关结果都会实时更新。")}</p><input class="edit-input" id="edit-number" type="number" step="any" value="${esc(t.value)}">${mode === "slider" ? `<input class="slider" id="number-slider" type="range" min="${min}" max="${max}" step="any" value="${v}"><div class="range-fields"><input class="edit-input" id="range-min" type="number" value="${min}"><input class="edit-input" id="range-max" type="number" value="${max}"></div><label><input type="checkbox" id="range-step"> ${tr("按整数调整")}</label>` : ""}<div class="dialog-actions"><button class="primary" data-action="cancel-slider">${tr("取消")}</button><button class="primary" data-action="close">${tr("完成")}</button></div>`,
      );
      const original = t.value;
      const preview = (value) => {
        overlay = validNumber(value) ? { [t.id]: value } : {};
        refreshValues();
      };
      sliderDraft = (accept) => {
        const value = $("#edit-number").value;
        overlay = {};
        if (accept && validNumber(value) && value !== original) {
          checkpoint();
          t.value = value;
          commit();
        } else {
          if (accept && !validNumber(value))
            toast(tr("请输入有效数字，已保留原值"));
          render();
        }
      };
      $("#edit-number").oninput = (e) => {
        preview(e.target.value);
        if ($("#number-slider")) $("#number-slider").value = e.target.value;
      };
      if (mode === "slider") {
        $("#number-slider").oninput = (e) => {
          $("#edit-number").value = e.target.value;
          preview(e.target.value);
        };
        for (let id of ["range-min", "range-max"])
          $("#" + id).oninput = () => {
            $("#number-slider").min = $("#range-min").value;
            $("#number-slider").max = $("#range-max").value;
          };
        $("#range-step").onchange = (e) =>
          ($("#number-slider").step = e.target.checked ? "1" : "any");
      }
    }
    async function aiRequest(url, body, signal, readHeaders) {
      const response = await fetch(url, {
        method: body ? "POST" : "GET",
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          "X-Xishu-Language": XishuLocale.current(),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal,
      });
      readHeaders?.(response.headers);
      if (response.status === 413)
        throw Object.assign(
          Error(tr("内容超过服务上限，请缩短本条消息或新建对话")),
          { noRetry: true },
        );

      let result;
      try {
        result = await response.json();
      } catch (error) {
        if (signal?.aborted) throw error;
        throw Error(tr("AI 服务暂不可用，请稍后重试"));
      }
      if (!response.ok) {
        const error = Error(
          result?.error
            ? XishuLocale.serviceMessage(result.error)
            : tr("请求失败"),
        );
        error.code = result?.code;
        error.status = response.status;
        throw error;
      }
      return result;
    }
    function mountAiConfig() {
      const effortLabels = {
        none: tr("关闭推理"),
        minimal: tr("极低"),
        low: tr("低"),
        medium: tr("中"),
        high: tr("高"),
        xhigh: tr("超高"),
        max: tr("最高"),
      };
      const form = $("#ai-config"),
        endpoint = $("#ai-endpoint"),
        key = $("#ai-key"),
        model = $("#ai-model");
      const status = $("#ai-key-status"),
        list = $("#ai-model-list"),
        effort = $("#ai-effort"),
        effortRow = $("#ai-effort-row");
      const manual = $("#ai-effort-manual");
      let saved = null,
        models = new Map(),
        availableEfforts = null,
        manualEffort = false;

      function refreshEffort(value = effort.value) {
        const id = model.value.trim();
        const isSaved =
          endpoint.value.trim() === saved?.api_endpoint && id === saved.model;
        const declared =
          models.get(id)?.efforts ?? (isSaved ? saved.model_efforts : null);
        const profile = saved?.reasoning_profiles?.find(({ pattern }) =>
          new RegExp(pattern, "i").test(id),
        );
        availableEfforts = declared ?? profile?.levels ?? null;
        const levels =
          availableEfforts ??
          (manualEffort
            ? saved?.effort_levels ?? Object.keys(effortLabels)
            : []);
        effort.replaceChildren(
          new Option(tr("服务商默认"), ""),
          ...levels.map((level) => new Option(effortLabels[level], level)),
        );
        effort.value = levels.includes(value) ? value : "";
        effortRow.hidden = !levels.length;
        manual.hidden = !id || availableEfforts !== null || manualEffort;
      }
      function showConfig(data) {
        saved = data;
        endpoint.value = data.api_endpoint || "https://api.deepseek.com";
        model.value = data.model || "";
        key.value = "";
        key.placeholder = data.configured
          ? tr("已填写，留空保留")
          : tr("填写 API 密钥");
        manualEffort = !!data.reasoning_effort;
        refreshEffort(data.reasoning_effort || "");
      }
      function credentials() {
        const draft = { api_endpoint: endpoint.value.trim() };
        if (key.value.trim()) draft.api_key = key.value.trim();
        return draft;
      }
      function draftConfig() {
        return {
          ...credentials(),
          config_revision: saved?.config_revision,
          model: model.value.trim(),
          reasoning_effort: effort.value,
          model_efforts: availableEfforts,
        };
      }
      function onAction(id, pending, run) {
        $("#" + id).onclick = async () => {
          form.disabled = true;
          status.textContent = pending;
          try {
            await run();
          } catch (error) {
            status.textContent = error.message;
            if (id === "ai-save-config" && error.status === 409) {
              try {
                const current = await aiRequest("/api/settings");
                const change = [
                  ["api_endpoint", tr("端点")],
                  ["model", tr("模型")],
                  ["reasoning_effort", tr("推理等级")],
                ]
                  .filter(([field]) => current[field] !== saved?.[field])
                  .map(([, label]) => label);
                models.clear();
                list.hidden = true;
                showConfig(current);
                status.textContent = tr(
                  "配置已更新，已重新载入服务端设置。请核对{0}后重新提交。",
                  change.join(" / ") || tr("当前配置"),
                );
              } catch {
                status.textContent = tr("配置有变化，请重新打开设置");
              }
            }
          } finally {
            form.disabled = false;
          }
        };
      }
      endpoint.oninput = () => {
        models.clear();
        list.hidden = true;
        manualEffort = false;
        refreshEffort("");
      };
      model.oninput = () => {
        list.value = models.has(model.value) ? model.value : "";
        manualEffort = false;
        refreshEffort("");
      };
      list.onchange = () => {
        if (!list.value) return;
        model.value = list.value;
        manualEffort = false;
        refreshEffort("");
      };
      manual.onclick = () => {
        manualEffort = true;
        refreshEffort("");
        effort.focus();
      };
      onAction("ai-pull-models", tr("正在拉取模型…"), async () => {
        const result = await aiRequest("/api/models", credentials());
        models = new Map(result.models.map((item) => [item.id, item]));
        list.replaceChildren(
          new Option(tr("选择已拉取的模型"), ""),
          ...result.models.map(
            (item) =>
              new Option(
                item.name && item.name !== item.id
                  ? item.name + " · " + item.id
                  : item.id,
                item.id,
              ),
          ),
        );
        list.value = models.has(model.value.trim()) ? model.value.trim() : "";
        list.hidden = !models.size;
        refreshEffort();
        status.textContent = models.size
          ? tr("已获取 {0} 个模型", models.size)
          : tr("服务未返回模型，可手动输入模型 ID");
      });
      onAction("ai-save-config", tr("保存中…"), async () => {
        const result = await aiRequest("/api/settings", draftConfig());
        showConfig(result);
        status.textContent = tr("已保存 · ") + result.model;
      });
      onAction("ai-test-config", tr("正在测试…"), async () => {
        const result = await aiRequest("/api/test", draftConfig());
        status.textContent = tr("连接成功 · ") + result.model;
      });
      aiRequest("/api/settings")
        .then((data) => {
          showConfig(data);
          status.textContent = data.configured
            ? tr("已配置 · ") + data.model
            : tr("请填写 API 密钥");
          form.disabled = false;
        })
        .catch((error) => {
          status.textContent =
            error.message || tr("读取配置失败，请稍后重新打开设置");
        });
    }

    const plans = XishuPlans({
      row,
      num,
      op,
      ref,
      esc,
      displayOp,
      freeY,
      spacing: ROW_SPACING,
    });
    let currentAttempt = 0;
    function applySuggestion(i, action) {
      const m = aiConversation[Number(i)];
      if (!m?.fingerprint || m.applied || m.canvasId !== activeCanvas.id)
        return;
      if (draft && !draft.commit()) return;
      if (m.fingerprint !== plans.fingerprint(state, activeCanvas.name)) {
        toast(tr("画布内容已变化，请重新发送修改要求"));
        return;
      }
      const result = action === "ai-replace" ? m.replace : m.proposal;
      if (!result) return;
      checkpoint(
        result.name !== undefined && result.name !== activeCanvas.name,
      );
      const settings = state.settings;
      state = result.state;
      state.settings = settings;
      if (result.name !== undefined) {
        activeCanvas.name = result.name;
        delete activeCanvas.autoName;
      }
      m.inserted = action === "ai-insert";
      m.applied = !m.inserted;
      m.proposal = null;
      if (m.applied) m.replace = null;
      commit();
      aiRender();
      toast(
        action === "ai-replace"
          ? tr("画布已替换，可撤销")
          : tr("修改已应用，可撤销"),
      );
    }
    function aiMakeReply(data, { target, snapshot, base, fingerprint }) {
      const content = JSON.stringify(data);
      const note =
        typeof data.note === "string" ? data.note.slice(0, 300) : null;
      const reply = { role: "assistant", content };
      if (data.status === "question")
        return {
          ...reply,
          text: String(data.question || tr("请补充计算条件")).slice(0, 1000),
        };
      if (data.status === "answer") {
        if (
          typeof data.text !== "string" ||
          !data.text.trim() ||
          data.text.length > 20000
        )
          throw Error(tr("AI 返回的文字内容不完整，请重试"));
        return { ...reply, text: data.text, copyable: true };
      }
      const baseReply = { ...reply, canvasId: target, fingerprint };
      if (data.status === "edit") {
        const proposal = plans.edit(data, base, snapshot);
        return {
          ...baseReply,
          text: note ?? tr("请核对修改内容"),
          changes: proposal.changes,
          preview: proposal.preview,
          proposal,
        };
      }
      const canReplace = plans.supportsReplace(base);
      if (data.status === "replace") {
        if (!canReplace)
          throw Object.assign(
            Error(tr("画布含 AI 无法保留的函数或运算，请改用局部修改")),
            { noRetry: true },
          );
        const replace = plans.generate(data, base, true);
        return {
          ...baseReply,
          text: note ?? tr("请核对整理后的画布"),
          preview: plans.replacementPreview(base, replace.preview),
          replacement: true,
          replace,
        };
      }
      const proposal = plans.generate(data, base);
      const allowReplace =
        canReplace && !!(base.rows.length || base.graphs.length);
      return {
        ...baseReply,
        text: note ?? tr("请核对数字和计算关系"),
        proposal,
        preview: proposal.preview,
        allowReplace,
        replace: allowReplace ? plans.generate(data, base, true) : null,
        originalRows: base.rows.length,
        originalGraphs: base.graphs.length,
      };
    }
    function aiCopy(index) {
      const text = aiConversation[Number(index)]?.text;
      if (typeof text === "string") return copyText(text);
    }
    function stopAI() {
      if (!aiController) return;
      const user = aiConversation.at(-1);
      if (user?.role === "user") {
        user.content = null;
        if (!$("#ai-text").value) $("#ai-text").value = user.text;
      }
      aiConversation.push({ role: "assistant", text: tr("本次请求已停止") });
      aiController.abort();
      aiController = null;
      aiBusy = false;
      aiRender();
    }

    let aiConversation = [],
      aiBusy = false,
      aiController = null;
    function aiDialog() {
      if (draft && !draft.commit()) return;
      let panel = $("#ai-panel");
      panel.hidden = false;
      document
        .querySelector('[data-action="ai-open"]')
        .setAttribute("aria-expanded", "true");
      aiRender();
      $("#ai-text").focus();
      drawLinks();
    }
    function aiClose() {
      $("#ai-panel").hidden = true;
      document
        .querySelector('[data-action="ai-open"]')
        .setAttribute("aria-expanded", "false");
      drawLinks();
    }
    function aiNew() {
      aiController?.abort();
      aiController = null;
      aiBusy = false;
      aiConversation = [];
      $("#ai-text").value = "";
      aiRender();
      $("#ai-text").focus();
    }
    function aiRender() {
      let chat = $("#ai-chat");
      if (!chat) return;
      chat.innerHTML = aiConversation.length
        ? aiConversation
            .map((m, i) =>
              m.role === "user"
                ? `<div class="ai-bubble ai-user"><span>${tr("你")}</span><div>${esc(m.text)}</div></div>`
                : `<div class="ai-bubble ai-assistant"><span>${tr("✦ AI 助手")}</span><div>${esc(m.text || "")}</div>${m.copyable ? `<button class="ai-copy" data-action="ai-copy" data-index="${i}">${tr("复制文字")}</button>` : ""}${m.preview ? `<div class="ai-preview">${m.preview}</div><button class="ai-insert" data-action="${m.replacement ? "ai-replace" : m.changes ? "ai-apply" : "ai-insert"}" data-index="${i}" ${m.applied || m.inserted ? "disabled" : ""}>${m.replacement ? (m.applied ? tr("已替换") : tr("替换当前画布")) : m.changes ? (m.applied ? tr("已应用") : tr("应用到画布")) : m.inserted ? tr("已插入") : tr("＋ 插入画布")}</button>${m.allowReplace ? `<div class="ai-replace-alternative">${tr("替换将移除原有 {0} 条算式和 {1} 个图表，可撤销。", m.originalRows, m.originalGraphs)}</div><button class="ai-insert" data-action="ai-replace" data-index="${i}" ${m.applied ? "disabled" : ""}>${m.applied ? tr("已替换") : tr("替换当前画布")}</button>` : ""}` : ""}</div>`,
            )
            .join("")
        : `<div class="ai-empty">${tr("输入明细或计算要求，")}<br>${tr("我会帮你整理成算式。")}</div>`;
      if (aiBusy)
        chat.insertAdjacentHTML(
          "beforeend",
          `<div class="ai-bubble ai-assistant ai-thinking"><span>${tr("✦ AI 助手")}</span><div>${tr("正在整理算式 ·")} ${currentAttempt}/3 <button data-action="ai-stop">${tr("停止")}</button></div></div>`,
        );
      chat.scrollTop = chat.scrollHeight;
      $("#ai-send").disabled = aiBusy;
    }
    function prepareMessages(snapshot) {
      if (JSON.stringify(snapshot).length > 40000)
        throw Error(tr("当前画布内容过多，请拆分画布后再发送"));
      const messages = aiConversation
        .filter((m) => m.content)
        .map(({ role, content }) => ({ role, content }));
      const encoder = new TextEncoder();
      const tooLong = () =>
        messages.length > 40 ||
        messages.some((m) => m.content.length > 20000) ||
        messages.reduce((n, m) => n + m.content.length, 0) > 50000 ||
        encoder.encode(JSON.stringify({ messages, canvas: snapshot }))
          .byteLength >
          65536 - 128;
      let trimmed = false;
      while (messages.length >= 3 && tooLong()) {
        messages.splice(0, 2);
        trimmed = true;
      }
      if (tooLong())
        throw Error(tr("消息与完整画布合计超过上限，请缩短本条消息或拆分画布"));
      if (trimmed) toast(tr("已省略较早的对话轮次，保留完整画布"));
      return messages;
    }
    async function aiReadReply(messages, context, signal) {
      let configRevision;
      for (let attempt = 0; attempt < 3; attempt++) {
        currentAttempt = attempt + 1;
        aiRender();
        const request = { messages, canvas: context.snapshot };
        if (attempt) request.retry = true;
        if (configRevision) request.config_revision = configRevision;
        let data;
        try {
          data = await aiRequest("/api/parse", request, signal, (headers) => {
            configRevision = headers.get("X-AI-Config-Revision");
          });
        } catch (e) {
          if (e.code !== "AI_READ_ERROR" || attempt === 2 || signal.aborted)
            throw e;
          continue;
        }
        try {
          return aiMakeReply(data, context);
        } catch (e) {
          if (e.noRetry || attempt === 2 || signal.aborted) throw e;
        }
      }
    }
    async function aiGenerate() {
      if (aiBusy) return;
      const input = $("#ai-text"),
        text = input.value.trim();
      if (!text) {
        input.focus();
        return;
      }
      if (draft && !draft.commit()) return;
      const context = {
        target: activeCanvas.id,
        snapshot: plans.snapshot(state, canvasTitle(activeCanvas)),
        base: JSON.parse(JSON.stringify(state)),
        fingerprint: plans.fingerprint(state, activeCanvas.name),
      };
      const user = { role: "user", text, content: text };
      // Discard complete rounds together, including unused document snapshots.
      if (aiConversation.length >= 40)
        aiConversation.splice(0, aiConversation.length - 38);
      aiConversation.push(user);
      input.value = "";
      aiBusy = true;
      const controller = (aiController = new AbortController());
      const timer = setTimeout(() => controller.abort(), 110000);
      try {
        const messages = prepareMessages(context.snapshot);
        const result = await aiReadReply(messages, context, controller.signal);
        if (aiController === controller && !controller.signal.aborted)
          aiConversation.push(result);
      } catch (error) {
        if (aiController !== controller) return;
        user.content = null;
        aiConversation.push({
          role: "assistant",
          text: controller.signal.aborted
            ? tr("请求超时，请稍后重试")
            : error.message,
        });
        if (!input.value) input.value = text;
      } finally {
        clearTimeout(timer);
        if (aiController === controller) {
          aiController = null;
          aiBusy = false;
          aiRender();
        }
      }
    }

    function settings() {
      dialog(
        `<h2>${tr("设置")}</h2><p>${tr("让这张稿纸更适合你的使用习惯。")}</p><div class="setting-row">${tr("角度单位")} <select id="angle"><option value="rad" ${state.settings.angle === "rad" ? "selected" : ""}>${tr("弧度")}</option><option value="deg" ${state.settings.angle === "deg" ? "selected" : ""}>${tr("角度")}</option></select></div><div class="setting-row">${tr("最多小数位")} <input type="number" id="decimals" min="0" max="12" value="${state.settings.decimals}"></div><div class="setting-row">${tr("夜间模式")} <input type="checkbox" id="dark" ${state.settings.dark ? "checked" : ""}></div><fieldset class="ai-settings" id="ai-config" disabled><legend>${tr("AI 配置")}</legend><label for="ai-endpoint">${tr("API 端点")}</label><input class="edit-input" id="ai-endpoint" type="url" spellcheck="false" placeholder="https://api.example.com/v1"><label for="ai-key">${tr("API 密钥")}</label><input class="edit-input" id="ai-key" type="password" autocomplete="new-password"><label for="ai-model">${tr("模型")}</label><div class="ai-model-controls"><input class="edit-input" id="ai-model" spellcheck="false" placeholder="${tr("手动输入模型 ID")}"><button type="button" id="ai-pull-models">${tr("拉取模型")}</button></div><select class="edit-input" id="ai-model-list" aria-label="${tr("选择已拉取的模型")}" hidden></select><label class="ai-effort-row" id="ai-effort-row" hidden>${tr("推理强度")}<select class="edit-input" id="ai-effort"></select></label><button type="button" class="ai-effort-manual" id="ai-effort-manual" hidden>${tr("手动指定推理强度")}</button><div class="backup-actions"><button type="button" id="ai-save-config">${tr("保存配置")}</button><button type="button" id="ai-test-config">${tr("测试连接")}</button></div><span id="ai-key-status" role="status">${tr("读取配置中…")}</span></fieldset><div class="setting-row"><label for="ai-enter-send">${tr("回车发送 AI 消息")}</label><input type="checkbox" id="ai-enter-send" ${workspace.aiEnterToSend === true ? "checked" : ""}></div><div class="setting-row backup-row">${tr("画布备份")} <span class="backup-actions"><button data-action="export-one">${tr("仅当前画布")}</button><button data-action="export-workspace">${tr("导出所有画布")}</button> <button data-action="import-workspace">${tr("导入画布备份")}</button></span><button data-action="restore-previous">${tr("恢复导入前版本")}</button><input id="workspace-file" type="file" accept=".json,application/json" hidden></div><div class="dialog-actions"><button data-action="reset">${tr("重置为演示版")}</button><button class="danger" data-action="clear-all">${tr("清除所有内容")}</button></div>`,
      );
      mountAiConfig();
      $("#ai-enter-send").onchange = (e) => {
        workspace.aiEnterToSend = e.target.checked;
        save(null, [], e.target.checked);
        syncAiSendHint();
      };
      $("#workspace-file").onchange = importWorkspaceFile;
      $("#angle").onchange = (e) => {
        checkpoint();
        state.settings.angle = e.target.value;
        commit();
      };
      $("#decimals").onchange = (e) => {
        const value = Number(e.target.value);
        if (!e.target.value || !XishuCore.decimals(value)) {
          e.target.value = state.settings.decimals;
          toast(tr("小数位须为 0 到 12 的整数"));
          return;
        }
        if (value !== state.settings.decimals) {
          checkpoint();
          state.settings.decimals = value;
          commit();
        }
      };
      $("#dark").onchange = (e) => {
        checkpoint();
        state.settings.dark = e.target.checked;
        document.body.classList.toggle("dark", state.settings.dark);
        save();
        drawLinks();
      };
    }
    function help() {
      dialog(
        `<h2>${tr("让数字连接起来")}</h2><p>${tr("一张稿纸，记录过程，也保留每个结果的来处。")}</p><div class="help-list"><div class="setting-row"><b>${tr("01 · 实时计算")}</b><span>${tr("双击输入数字原位修改，结果随之更新。")}</span></div><div class="setting-row"><b>${tr("02 · 链接数字")}</b><span>${tr("选中结果后按运算符，或点击“链接到新算式”。")}</span></div><div class="setting-row"><b>${tr("03 · 标签和滑块")}</b><span>${tr("双击数字上方的标签直接编辑，或点击“标签编辑”批量填写。")}</span></div><div class="setting-row"><b>${tr("04 · 绘制曲线")}</b><span>${tr("选中数字作为 x，结果作为 y，调整坐标范围。")}</span></div><div class="setting-row"><b>${tr("05 · 自由整理")}</b><span>${tr("在空白处按住鼠标左键拖动可框选算式。拖动选中算式的定位图标或等号可一起移动，双击定位图标可一起整理，右键可删除所选算式。按 Esc 取消选择。")}</span></div><div class="setting-row"><b>${tr("06 · 添加说明")}</b><span>${tr("点击“插入文本框”后点击空白处；双击编辑标题和正文；拖动定位图标移动，双击图标自动排列。")}</span></div><div class="setting-row"><b>${tr("07 · 分栏参考线")}</b><span>${tr("点击“参考线”后在空白处添加，完成后隐藏；双击定位图标在各自分栏内排列。")}</span></div></div><p class="license-notice">${tr("© 2026 Xishu Contributors · 矽数 Web")} ${document.querySelector('meta[name="application-version"]')?.content || ""}<br>${tr("本程序可按")} <a href="LICENSE.txt" target="_blank" rel="noopener">${tr("GNU AGPL 第 3 版")}</a>${tr("修改与再分发，不提供任何担保。")}<a href="THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener">${tr("第三方声明")}</a></p><div class="dialog-actions"><button class="primary" data-action="close">${tr("开始使用")}</button></div>`,
      );
    }
    function renameCanvas(name, id = activeCanvas.id) {
      let trimmed = name.trim(),
        canvas = workspace.canvases.find((c) => c.id === id);
      if (!canvas || !trimmed || trimmed.length > 40) return false;
      if (canvasTitle(canvas) === trimmed) return true;
      if (canvas.id === activeCanvas.id) checkpoint(true);
      canvas.name = trimmed;
      delete canvas.autoName;
      save(canvas);
      renderCanvasList();
      return true;
    }
    function renameCanvasDialog(id = activeCanvas.id) {
      let canvas = workspace.canvases.find((c) => c.id === id);
      if (!canvas) return;
      canvasDialogId = id;
      dialog(
        `<h2>${tr("重命名画布")}</h2><p>${tr("给这张画布起一个容易找到的名字。")}</p><input class="edit-input" id="canvas-rename-input" maxlength="40" value="${esc(canvasTitle(canvas))}" aria-label="${tr("画布名称")}"><p class="field-error" id="canvas-rename-error"></p><div class="dialog-actions"><button data-action="close">${tr("取消")}</button><button class="primary" data-action="confirm-rename-canvas">${tr("保存")}</button></div>`,
      );
      let input = $("#canvas-rename-input");
      input.focus();
      input.select();
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          action("confirm-rename-canvas");
        } else if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      });
    }
    function deleteCanvasDialog(id = activeCanvas.id) {
      let canvas = workspace.canvases.find((c) => c.id === id);
      if (!canvas) return;
      canvasDialogId = id;
      dialog(
        `<h2>${tr("删除画布？")}</h2><p>${tr("“{0}”及其中的算式、图表和说明将被删除，此操作无法撤销。", esc(canvasTitle(canvas)))}</p><div class="dialog-actions"><button data-action="close">${tr("取消")}</button><button class="delete-confirm" data-action="confirm-delete-canvas">${tr("删除画布")}</button></div>`,
      );
    }
    function deleteCurrentCanvas(id = activeCanvas.id) {
      setGuideMode(false);
      noteEditor?.finish();
      setNoteMode(false);
      selectedNoteId = null;
      let index = workspace.canvases.findIndex((c) => c.id === id),
        settings = { ...state.settings };
      if (index < 0) return;
      conversations.delete(id);
      histories.delete(id);
      workspace.canvases.splice(index, 1);
      if (id !== activeCanvas.id) {
        close();
        save(null, [id]);
        renderCanvasList();
        return;
      }
      leaveCanvas(true);
      const needNew = !workspace.canvases.length;
      if (needNew) {
        let id = uid();
        workspace.canvases.push({
          id,
          name: "画布 1",
          autoName: 1,
          state: {
            rows: [],
            graphs: [],
            settings,
            activeRow: null,
            selected: null,
          },
        });
      }
      activeCanvas =
        workspace.canvases[Math.min(index, workspace.canvases.length - 1)];
      state = activeCanvas.state;
      clearRowSelection();
      workspace.activeId = activeCanvas.id;
      history = [];
      redoHistory = [];
      labelMode = false;
      contextVisible = false;
      let pendingDraft = draft;
      draft = null;
      pendingDraft?.remove();
      close();
      enterCanvas();
      normalizePositions();
      save(needNew ? activeCanvas : null, [id]);
      render();
    }
    function editOneLabel() {
      let l = selected(),
        id = state.selected?.tokenId;
      if (!l || (!l.result && l.token.type === "op")) return;
      let anchor = document.querySelector(`[data-token="${id}"]`),
        label = anchor?.closest(".token-wrap")?.querySelector(".token-label");
      if (!label) return;
      let input = document.createElement("input");
      input.className = "token-label label-input";
      let colors = referenceColors.get(sourceId(id));
      if (colors) {
        input.classList.add("reference-label");
        input.style.setProperty("--ref-light", colors[0]);
        input.style.setProperty("--ref-dark", colors[1]);
      }
      input.type = "text";
      input.maxLength = 40;
      input.placeholder = tr("添加标签");
      input.value = labelValue(id);
      input.setAttribute("aria-label", tr("编辑数字标签"));
      label.replaceWith(input);
      let editing = true;
      let finish = (save) => {
        if (!editing) return;
        editing = false;
        if (save) saveOneLabel(input.value, id);
        else render();
      };
      input.addEventListener("keydown", (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      });
      input.addEventListener("blur", () => finish(true));
      input.focus({ preventScroll: true });
      input.select();
    }
    function saveOneLabel(value, id = state.selected?.tokenId) {
      let l = locate(id);
      if (!l || (!l.result && l.token.type === "op")) return;
      let current = labelValue(id);
      if (value !== current) {
        checkpoint();
        updateLabel(id, value);
        commit();
      } else render();
    }
    function action(a, element) {
      if (a === "cancel-slider") {
        sliderDraft?.(false);
        sliderDraft = null;
        close();
      } else if (a === "export-one") exportWorkspace(true);
      else if (a === "restore-previous") restorePrevious();
      else if (a === "ai-stop") stopAI();
      else if (a === "reconnect") reconnect();
      else if (a === "guides") {
        setGuideMode(!guideMode);
      } else if (a === "insert-note") {
        if (draft && !draft.commit()) return;
        if (element?.dataset.noteX !== undefined)
          editNote(null, {
            x: Number(element.dataset.noteX),
            y: Number(element.dataset.noteY),
          });
        else {
          setNoteMode(!noteMode);
          if (noteMode) toast(tr("点击画布空白处放置文本框，Esc 取消"));
        }
      } else if (a === "ai-open") aiDialog();
      else if (a === "ai-close") aiClose();
      else if (a === "ai-new") aiNew();
      else if (a === "ai-send") aiGenerate();
      else if (["ai-insert", "ai-replace", "ai-apply"].includes(a))
        applySuggestion(element?.dataset.index, a);
      else if (a === "ai-copy") aiCopy(element?.dataset.index);
      else if (a === "label-one") editOneLabel();
      else if (a === "rename-canvas") renameCanvasDialog();
      else if (a === "confirm-rename-canvas") {
        if (renameCanvas($("#canvas-rename-input").value, canvasDialogId))
          close();
        else
          $("#canvas-rename-error").textContent =
            tr("请输入 1–40 个字符的画布名称");
      } else if (a === "delete-canvas") deleteCanvasDialog();
      else if (a === "confirm-delete-canvas")
        deleteCurrentCanvas(canvasDialogId);
      else if (a === "new-canvas") {
        createCanvas();
      } else if (a === "labels") {
        setGuideMode(false);
        clearRowSelection();
        labelMode = !labelMode;
        render();
      } else if (a === "undo") undo();
      else if (a === "redo") redo();
      else if (a === "settings") settings();
      else if (a === "export-workspace") exportWorkspace();
      else if (a === "import-workspace") $("#workspace-file").click();
      else if (a === "export-image") exportImage();
      else if (a === "help") help();
      else if (a === "close") close();
      else if (a === "slider") edit(a);
      else if (a === "graph") {
        let l = selected();
        if (l && !l.result && l.token.type === "num") {
          checkpoint();
          state.graphs.push({
            id: uid(),
            rowId: l.row.id,
            tokenId: l.token.id,
            min: 0,
            max: 10,
            ymin: -10,
            ymax: 10,
            x: l.row.x + 80,
            y: l.row.y + 110,
          });
          commit();
          toast(tr("已创建曲线图"));
        }
      } else if (a === "link") {
        let l = selected();
        if (l) {
          checkpoint();
          if (l.result) l.row.resultLinked = true;
          newRow([
            ref(
              state.selected.tokenId,
              l.result ? l.row.resultLabel : l.token.label,
            ),
          ]);
          commit();
          toast(tr("已创建链接，继续输入运算符"));
        }
      } else if (a === "copy") {
        let l = selected(),
          v = l
            ? l.result
              ? fmt(evaluate(l.row))
              : l.token.type === "op"
                ? l.token.value
                : fmt(tokenValue(l.token))
            : "";
        copyText(v);
      } else if (a === "reset" || a === "clear-all") {
        dialog(
          `<h2>${a === "reset" ? tr("重置为演示版？") : tr("清除所有内容？")}</h2><p>${tr("当前稿纸会被替换。此操作可以通过撤销恢复。")}</p><div class="dialog-actions"><button data-action="close">${tr("取消")}</button><button class="primary" data-action="${a === "reset" ? "confirm-reset" : "confirm-clear"}">${tr("确认")}</button></div>`,
        );
      } else if (a === "confirm-reset") {
        setGuideMode(false);
        checkpoint();
        state = demo();
        close();
        commit();
      } else if (a === "confirm-clear") {
        setGuideMode(false);
        checkpoint();
        state.rows = [];
        state.graphs = [];
        state.notes = [];
        state.guides = [];
        state.selected = null;
        state.activeRow = null;
        close();
        commit();
      } else if (a === "share") {
        dialog(
          `<h2>${tr("分享计算稿纸")}</h2><p>${tr("通过浏览器打印，或选择“存储为 PDF”。也可以复制所有算式的文本。")}</p><div class="dialog-actions"><button class="primary" data-action="print">${tr("打印 / 保存 PDF")}</button><button data-action="export-image">${tr("保存为 PNG 图片")}</button><button data-action="copy-all">${tr("复制算式文本")}</button></div>`,
        );
      } else if (a === "print") {
        close();
        printSheet();
      } else if (a === "copy-all") {
        let text = withEngine(() =>
          state.rows
            .map(
              (r) =>
                r.tokens
                  .map((t) =>
                    t.type === "num"
                      ? t.value
                      : t.type === "ref"
                        ? fmt(tokenValue(t))
                        : displayOp(t.value),
                  )
                  .join(" ") +
                " = " +
                fmt(evaluate(r)),
            )
            .join("\n"),
        );
        close();
        copyText(text);
      }
    }

    async function copyText(text) {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          toast(tr("已复制"));
          return;
        } catch {}
      }
      const field = document.createElement("textarea");
      field.value = text;
      field.style.cssText = "position:fixed;left:-9999px";
      document.body.appendChild(field);
      try {
        field.select();
        if (document.execCommand("copy")) {
          toast(tr("已复制"));
          return;
        }
      } catch {
      } finally {
        field.remove();
      }
      dialog(
        `<h2>${tr("请手动复制")}</h2><textarea id="copy-field" readonly rows="6"></textarea>`,
      );
      $("#copy-field").value = text;
      $("#copy-field").select();
    }
    function downloadBlob(blob, name) {
      try {
        const url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        toast(tr("已发起下载"));
      } catch (e) {
        toast(e.message || tr("无法发起下载"));
      }
    }
    function printSheet() {
      try {
        window.print();
      } catch (e) {
        toast(e.message || tr("无法打开打印"));
      }
    }
    function safeFilename(name) {
      return (
        name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim() || tr("画布")
      ).slice(0, 80);
    }
    function exportWorkspace(single = false) {
      // Emergency export must work even if every persistence operation fails.
      activeCanvas.state = state;
      const data = {
        ...workspace,
        activeId: activeCanvas.id,
        canvases: (single ? [activeCanvas] : workspace.canvases).map(
          XishuModel.snapshot,
        ),
      };
      const file = new Blob([JSON.stringify(XishuModel.backup(data))], {
        type: "application/json",
      });
      return downloadBlob(
        file,
        single
          ? safeFilename(canvasTitle(activeCanvas)) + ".json"
          : tr("矽数-画布备份.json"),
      );
    }
    const validateWorkspace = XishuModel.validate;
    function resetWorkspace(next, id = next.activeId) {
      const pending = draft;
      draft = null;
      pending?.remove();
      aiController?.abort();
      aiController = null;
      aiBusy = false;
      aiConversation = [];
      conversations.clear();
      histories.clear();
      history = [];
      redoHistory = [];
      checkpointBefore = null;
      workspace = next;
      activeCanvas =
        workspace.canvases.find((c) => c.id === id) || workspace.canvases[0];
      workspace.activeId = activeCanvas.id;
      state = activeCanvas.state;
      setGuideMode(false);
      setNoteMode(false);
      selectedNoteId = null;
      clearRowSelection();
      labelMode = false;
      contextVisible = false;
      contextMenu = null;
      inlineEdit = null;
      engine = null;
      charts.clear();
      enterCanvas();
      close();
      render();
    }
    async function install(ws, warnings) {
      if (importing) return;
      const summary = ws.canvases.reduce(
        (out, { state: s }) => [
          out[0] + s.rows.length,
          out[1] + s.notes.length,
          out[2] + s.guides.length,
          out[3] + s.graphs.length,
        ],
        [0, 0, 0, 0],
      );
      const detail = tr(
        "{0} 张画布、{1} 条算式、{2} 个文本框、{3} 条参考线、{4} 张图表。",
        ws.canvases.length,
        ...summary,
      );
      const warning = warnings.length
        ? "\n" +
          tr("请核对 {0} 处提示", warnings.length) +
          "\n" +
          warnings.slice(0, 6).join("\n")
        : "";
      const previous = workspace;
      if (
        !window.confirm(
          detail +
            warning +
            "\n" +
            tr(
              "将替换本设备的 {0} 张画布并保留一次导入前版本。继续吗？",
              previous.canvases.length,
            ),
        )
      )
        return;
      importing = true;
      document.body.inert = true;
      try {
        await store.importAll(ws);
        try {
          resetWorkspace(ws);
        } catch (e) {
          await store.importAll(previous);
          resetWorkspace(previous);
          throw Error(tr("画布显示失败，已恢复导入前版本"));
        }
        toast(tr("画布备份已导入"));
      } finally {
        importing = false;
        document.body.inert = false;
      }
    }
    async function restorePrevious() {
      try {
        const ws = await store.previous();
        if (!ws) {
          toast(tr("没有可恢复的导入记录"));
          return;
        }
        const warnings = [];
        await install(
          validateWorkspace(XishuModel.backup(ws), warnings),
          warnings,
        );
      } catch (e) {
        toast(tr("恢复失败 · ") + e.message);
      }
    }
    async function importWorkspaceFile(event) {
      const input = event.target,
        file = input.files?.[0];
      input.value = "";
      if (!file) return;
      try {
        if (
          file.size > 20 * 1024 * 1024 &&
          !window.confirm(
            tr("文件超过 20 MiB，读取时可能较慢。继续检查并尝试恢复吗？"),
          )
        )
          return;
        const data = JSON.parse(await file.text());
        const warnings = [];
        const ws = validateWorkspace(data, warnings);
        await install(ws, warnings);
      } catch (e) {
        toast(
          tr("导入失败 · ") +
            (e instanceof SyntaxError ? tr("文件不是有效的 JSON") : e.message),
        );
      }
    }

    function prepareImageExport(root) {
      root
        .querySelectorAll("#layout-guides,#selection-box")
        .forEach((el) => el.remove());
      root.querySelectorAll(".label-input").forEach((input) => {
        let span = input.ownerDocument.createElement("span");
        span.className = input.className.replace(/\blabel-input\b/g, "").trim();
        span.style.cssText = input.style.cssText;
        span.textContent = input.value;
        input.replaceWith(span);
      });
      root
        .querySelectorAll(".selected")
        .forEach((el) => el.classList.remove("selected"));
      root
        .querySelectorAll(".row-active,.note-selected,.row-multi-selected")
        .forEach((el) =>
          el.classList.remove(
            "row-active",
            "note-selected",
            "row-multi-selected",
          ),
        );
      root
        .querySelectorAll(".drag,.graph-grip,[data-graph-delete],.note-tools")
        .forEach((el) => {
          el.style.visibility = "hidden";
        });
    }
    function imageExportBounds(surface, padding = 20) {
      const measurement = surface.cloneNode(true);
      measurement.removeAttribute("id");
      measurement.setAttribute("aria-hidden", "true");
      Object.assign(measurement.style, {
        position: "fixed",
        left: "-100000px",
        top: "0",
        minWidth: "0",
        minHeight: "0",
        pointerEvents: "none",
        visibility: "hidden",
      });
      document.body.appendChild(measurement);
      try {
        prepareImageExport(measurement);
        const elements = measurement.querySelectorAll(
          ".text-note,.note-content,.calc-row,.graph-card,.calc-row .token-label,.calc-row [data-token],.calc-row .equals",
        );
        const base = measurement.getBoundingClientRect();
        let left = Infinity,
          top = Infinity,
          right = -Infinity,
          bottom = -Infinity;
        for (const el of elements) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          left = Math.min(left, r.left - base.left);
          top = Math.min(top, r.top - base.top);
          right = Math.max(right, r.right - base.left);
          bottom = Math.max(bottom, r.bottom - base.top);
        }
        if (!Number.isFinite(left))
          throw Error(tr("画布为空，请先添加算式、图表或文本框"));
        let x = Math.floor(left) - padding,
          y = Math.floor(top) - padding,
          width = Math.ceil(right) - x + padding,
          height = Math.ceil(bottom) - y + padding;
        if (width * height > 60000000 || width > 16000 || height > 16000)
          throw Error(tr("内容范围太大，请缩小画布内容间距"));
        return { x, y, width, height };
      } finally {
        measurement.remove();
      }
    }
    async function exportImage() {
      try {
        noteEditor?.finish();
        if (draft && !draft.commit()) return;
        close();
        const fileName = canvasTitle(activeCanvas);
        let surface = $("#surface"),
          bounds = imageExportBounds(surface),
          surfaceWidth = surface.scrollWidth,
          surfaceHeight = surface.scrollHeight;
        let image = await html2canvas(surface, {
          ...bounds,
          backgroundColor: state.settings.dark ? "#11161D" : "#ffffff",
          scale: 1,
          useCORS: false,
          ignoreElements: (el) =>
            el.id === "context-tools" ||
            el.id === "alignment-guide" ||
            el.id === "layout-guides" ||
            el.id === "selection-box",
          onclone: (doc, clonedSurface) => {
            let canvas = doc.querySelector("#canvas");
            canvas.style.overflow = "visible";
            canvas.style.height = surfaceHeight + "px";
            canvas.style.width = surfaceWidth + "px";
            prepareImageExport(clonedSurface);
          },
        });
        const blob = await new Promise((resolve) =>
          image.toBlob(resolve, "image/png"),
        );
        if (!blob) throw Error(tr("无法编码图片"));
        await downloadBlob(blob, safeFilename(fileName) + ".png");
      } catch (err) {
        toast(tr("图片导出失败：") + err.message);
      }
    }
    function selectToken(id) {
      clearRowSelection();
      selectedNoteId = null;
      document
        .querySelectorAll(".note-selected")
        .forEach((el) => el.classList.remove("note-selected"));
      let l = locate(id);
      if (!l) return;
      dismissContext();
      state.selected = { rowId: l.row.id, tokenId: id };
      state.activeRow = l.row.id;
      document
        .querySelectorAll("[data-token]")
        .forEach((el) =>
          el.classList.toggle("selected", el.dataset.token === id),
        );
      document.querySelectorAll(".calc-row").forEach((el) => {
        if (el.classList.contains("row-active") || el.dataset.row === l.row.id)
          el._markup = null;
        el.classList.toggle("row-active", el.dataset.row === l.row.id);
      });
      renderInfo();
      drawLinks();
    }
    let previewFrame;
    function refreshValues() {
      if (typeof requestAnimationFrame === "undefined") return paintPreview();
      if (!previewFrame)
        previewFrame = requestAnimationFrame(() => {
          previewFrame = 0;
          if (sliderDraft || inlineEdit) paintPreview();
        });
    }
    function paintPreview() {
      const lookup = XishuCore.index(state),
        preview = lookup.sample(overlay);
      document.querySelectorAll("[data-token]").forEach((el) => {
        const l = lookup.items.get(el.dataset.token);
        if (!l || el.tagName === "INPUT") return;
        const node = el.closest?.("[data-row]");
        if (node) node._markup = null;
        if (l.result) el.textContent = fmt(preview.result(l.row).v);
        else if (l.token.type === "ref")
          el.textContent = fmt(preview.value(l.token).v);
        else if (l.token.type === "num")
          el.textContent = overlay[l.token.id] ?? l.token.value;
      });
      withEngine(() => {
        for (const g of state.graphs) {
          const node = document.querySelector(
            '[data-move-graph="' + g.id + '"]',
          )?.parentElement;
          if (!node) continue;
          const tmp = document.createElement("template");
          tmp.innerHTML = graphHTML(g);
          const chart = tmp.content.querySelector("svg");
          if (chart) {
            node.querySelector("svg")?.replaceWith(chart);
            node._markup = null;
          }
        }
      });
      scheduleLinks();
    }

    const validNumber = XishuCore.validNumber;
    function editInline(id, el) {
      contextVisible = false;
      renderInfo();
      let l = locate(id);
      if (!l) return;
      if (!l.result && l.token.type === "ref") l = locate(l.token.source);
      if (!l || l.result || l.token.type !== "num") {
        toast(tr("结果由算式计算，请双击输入数字进行修改"));
        return;
      }
      let token = l.token,
        original = token.value,
        changed = false;
      let input = document.createElement("input");
      input.className = "inline-number";
      input.type = "text";
      input.inputMode = "text";
      input.value = token.value;
      input.dataset.token = id;
      input.setAttribute("aria-label", tr("编辑数字"));
      el.replaceWith(input);
      inlineEdit = input;
      let resize = () =>
        (input.style.width = Math.max(2, input.value.length + 1) + "ch");
      resize();
      input.focus();
      input.select();
      input.addEventListener("input", () => {
        resize();
        const valid = validNumber(input.value);
        input.classList.toggle(
          "invalid",
          !valid && !parseExpression(input.value),
        );
        overlay = valid ? { [token.id]: input.value } : {};
        refreshValues();
      });
      function finish(cancel) {
        if (inlineEdit !== input) return;
        inlineEdit = null;
        overlay = {};
        const value = input.value;
        if (!cancel && value !== original) {
          if (validNumber(value)) {
            checkpoint();
            token.value = value;
            commit();
            return;
          }
          const parsed = parseExpression(value),
            first = parsed?.find((t) => t.type === "num");
          if (parsed && first) {
            checkpoint();
            first.id = token.id;
            first.label = token.label;
            const replacement =
              l.row.tokens.length > 1 ? [op("("), ...parsed, op(")")] : parsed;
            l.row.tokens.splice(l.row.tokens.indexOf(token), 1, ...replacement);
            l.row.standalone = false;
            commit();
            return;
          }
          toast(tr("请输入有效算式，已保留原值"));
        }
        render();
      }
      input.addEventListener("keydown", (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (["Enter", "Escape"].includes(e.key)) {
          e.preventDefault();
          finish(e.key === "Escape");
        }
      });
      input.addEventListener("blur", () => finish(false));
    }

    function parseExpression(text, { allowIncomplete = false } = {}) {
      let value = text.trim().replace(/=$/, "").trim();
      if (!value) return null;
      let ts = [],
        pos = 0,
        balance = 0;
      while (pos < value.length) {
        if (/\s/.test(value[pos])) {
          pos++;
          continue;
        }
        let rest = value.slice(pos),
          match = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
        if (match) {
          if (!validNumber(match[0])) return null;
          ts.push(num(match[0]));
          pos += match[0].length;
          continue;
        }
        match = rest.match(
          /^(asin|acos|atan|sqrt|floor|ceil|sin|cos|tan|log|ln|exp|abs|mod|pi|e)(?![a-z])/i,
        );
        if (match) {
          let name = match[0].toLowerCase();
          ts.push(op(name === "pi" ? "π" : name));
          pos += match[0].length;
          continue;
        }
        let ch = value[pos];
        if ("+-*/×÷^()%!π".includes(ch)) {
          ts.push(op(ch === "*" ? "×" : ch === "/" ? "÷" : ch));
          if (ch === "(") balance++;
          if (ch === ")" && --balance < 0) return null;
          pos++;
          continue;
        }
        return null;
      }
      if (balance !== 0) return null;
      let test = row(ts);
      if (Number.isFinite(evaluate(test))) return ts;
      let last = ts.at(-1);
      if (
        allowIncomplete &&
        last?.type === "op" &&
        ["+", "-", "×", "÷", "^", "mod"].includes(last.value) &&
        ts.length > 1 &&
        Number.isFinite(evaluate(row(ts.slice(0, -1))))
      )
        return ts;
      return null;
    }
    function canvasPoint(event, canvas) {
      let bounds = canvas.getBoundingClientRect();
      return {
        x:
          event.clientX -
          bounds.left -
          (canvas.clientLeft || 0) +
          (canvas.scrollLeft || 0),
        y:
          event.clientY -
          bounds.top -
          (canvas.clientTop || 0) +
          (canvas.scrollTop || 0),
      };
    }
    function isCanvasBackground(target) {
      return ["surface", "rows", "graphs", "notes", "canvas"].includes(
        target.id,
      );
    }
    function showRowSelection(ids = selectedRows) {
      for (const el of document.querySelectorAll("#rows .calc-row")) {
        el.classList.toggle("row-multi-selected", ids.has(el.dataset.row));
      }
    }
    function clearRowSelection() {
      if (!selectedRows.size) return;
      selectedRows.clear();
      showRowSelection();
    }
    function updateMarquee(e) {
      const drag = marqueeDrag,
        canvas = $("#canvas"),
        box = $("#selection-box");
      if (drag.cancelled) return;
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY) < 6)
          return;
        drag.moved = true;
        canvas.setPointerCapture(e.pointerId);
      }
      const point = canvasPoint(e, canvas);
      const x = Math.max(
        canvas.scrollLeft,
        Math.min(point.x, canvas.scrollLeft + canvas.clientWidth),
      );
      const y = Math.max(
        canvas.scrollTop,
        Math.min(point.y, canvas.scrollTop + canvas.clientHeight),
      );
      const left = Math.min(x, drag.start.x),
        right = Math.max(x, drag.start.x);
      const top = Math.min(y, drag.start.y),
        bottom = Math.max(y, drag.start.y);
      Object.assign(box.style, {
        left: left + "px",
        top: top + "px",
        width: right - left + "px",
        height: bottom - top + "px",
      });
      box.hidden = false;
      const surface = $("#surface").getBoundingClientRect();
      drag.hits = new Set();
      for (const el of document.querySelectorAll("#rows .calc-row")) {
        const bounds = el.getBoundingClientRect();
        if (
          bounds.right > surface.left + left &&
          bounds.left < surface.left + right &&
          bounds.bottom > surface.top + top &&
          bounds.top < surface.top + bottom
        )
          drag.hits.add(el.dataset.row);
      }
      showRowSelection(drag.hits);
    }
    function finishMarquee(commit = false) {
      const drag = marqueeDrag;
      marqueeDrag = null;
      if (!drag?.moved) return;
      $("#selection-box").hidden = true;
      if (commit && !drag.cancelled) {
        selectedRows = drag.hits;
        selectedNoteId = null;
        state.selected = null;
        state.activeRow = null;
        for (const el of document.querySelectorAll(
          ".row-active,.token.selected,.note-selected",
        )) {
          el.classList.remove("row-active", "selected", "note-selected");
        }

        drawLinks();
      }
      showRowSelection();
    }
    function suppressDragClick() {
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 0);
    }
    $("#canvas").addEventListener("pointerdown", (e) => {
      if (
        e.pointerType !== "mouse" ||
        e.button !== 0 ||
        pointerDrag ||
        marqueeDrag ||
        !isCanvasBackground(e.target) ||
        guideMode ||
        noteMode ||
        labelMode
      )
        return;
      dismissContext();
      marqueeDrag = {
        pointerId: e.pointerId,
        start: canvasPoint(e, $("#canvas")),
        clientX: e.clientX,
        clientY: e.clientY,
        moved: false,
      };
    });
    $("#canvas").addEventListener("lostpointercapture", (e) => {
      if (marqueeDrag?.pointerId === e.pointerId) finishMarquee();
    });
    window.addEventListener?.("blur", () => {
      finishMarquee();
      if (pointerDrag?.kind === "group") {
        finishGroupMove(pointerDrag, false);
        pointerDrag = null;
      }
    });
    function previewGroupMove(drag, dx, dy) {
      drag.dx = Math.max(-drag.left, Math.round(dx));
      drag.dy = Math.max(-drag.top, Math.round(dy));
      for (const { row, element } of drag.rows) {
        element.style.left = row.x + drag.dx + "px";
        element.style.top = row.y + drag.dy + "px";
      }
    }
    function finishGroupMove(drag, commit) {
      if (!drag.moved) return;
      if (commit && !drag.cancelled && (drag.dx || drag.dy)) {
        checkpoint();
        for (const { row } of drag.rows) {
          row.x += drag.dx;
          row.y += drag.dy;
        }
        commit();
      } else previewGroupMove(drag, 0, 0);
    }
    function draftPosition(point) {
      return { x: Math.max(0, point.x - 35), y: Math.max(0, point.y - 27) };
    }
    function createDraft(x, y) {
      selectedNoteId = null;
      document
        .querySelectorAll(".note-selected")
        .forEach((el) => el.classList.remove("note-selected"));
      if (draft) {
        if (!draft.commit()) return;
      }
      clearRowSelection();
      state.selected = null;
      state.activeRow = null;
      document
        .querySelectorAll("[data-token].selected")
        .forEach((el) => el.classList.remove("selected"));
      document
        .querySelectorAll(".calc-row.row-active")
        .forEach((el) => el.classList.remove("row-active", "note-selected"));
      drawLinks();
      let wrap = document.createElement("div");
      wrap.className = "expression-draft";
      wrap.style.left = Math.max(0, x) + "px";
      wrap.style.top = Math.max(0, y) + "px";
      wrap.innerHTML = `<div class="draft-line"><span class="draft-handle" aria-hidden="true">⠿</span><div class="draft-content"><span class="token-label"></span><div class="draft-equation"><input class="expression-input" type="text" spellcheck="false"><span class="draft-preview" aria-live="polite"></span></div></div></div><span class="expression-error"></span>`;
      $("#surface").appendChild(wrap);
      draft = wrap;
      let input = wrap.querySelector("input"),
        error = wrap.querySelector(".expression-error"),
        preview = wrap.querySelector(".draft-preview");
      function resizeInput() {
        input.style.width = input.value
          ? Math.max(2, input.value.length + 1) + "ch"
          : Math.max(4.5, input.placeholder.length * 0.56) + "em";
      }
      wrap.refreshLanguage = () => {
        input.placeholder = tr("输入算式");
        input.setAttribute("aria-label", tr("输入新算式"));
        if (error.textContent)
          error.textContent = tr("算式有误，请检查后按 Enter");
        resizeInput();
      };
      let update = () => {
        resizeInput();
        error.textContent = "";
        input.classList.remove("invalid");
        let tokens = parseExpression(input.value);
        preview.textContent = tokens ? "=  " + fmt(evaluate(row(tokens))) : "";
      };
      wrap.commit = () => {
        if (draft !== wrap) return true;
        if (!input.value.trim()) {
          draft = null;
          wrap.remove();
          return true;
        }
        let tokens = parseExpression(input.value, { allowIncomplete: true });
        if (!tokens) {
          error.textContent = tr("算式有误，请检查后按 Enter");
          input.classList.add("invalid");
          return false;
        }
        checkpoint();
        let r = newRow(tokens, { x: Math.max(0, x), y: Math.max(0, y) });
        state.selected = { rowId: r.id, tokenId: r.resultId };
        draft = null;
        wrap.remove();
        commit();
        return true;
      };
      input.addEventListener("input", update);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          wrap.commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          if (draft === wrap) draft = null;
          wrap.remove();
        }
      });
      input.addEventListener("blur", () => wrap.commit());
      wrap.refreshLanguage();
      update();
      input.focus({ preventScroll: true });
    }
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (noteEditor && !noteEditor.wrap.contains(e.target))
          noteEditor.finish();
      },
      true,
    );
    window.addEventListener?.("beforeunload", () => noteEditor?.finish());
    window.addEventListener?.("beforeprint", () => noteEditor?.finish());
    document.addEventListener("pointerdown", (e) => {
      if (!guideMode || (e.button !== undefined && e.button !== 0)) return;
      const handle = e.target.closest("[data-move-guide]"),
        guide =
          handle && state.guides.find((g) => g.id === handle.dataset.moveGuide);
      if (!guide) return;
      e.preventDefault();
      dismissContext();
      guideDrag = {
        id: guide.id,
        pointerId: e.pointerId,
        startX: canvasPoint(e, $("#canvas")).x,
        originalX: guide.x,
        moved: false,
      };
    });
    document.addEventListener("pointermove", (e) => {
      if (!guideDrag || e.pointerId !== guideDrag.pointerId) return;
      const drag = guideDrag,
        dx = canvasPoint(e, $("#canvas")).x - drag.startX,
        guide = state.guides.find((g) => g.id === drag.id);
      if (!guide || (!drag.moved && Math.abs(dx) < 6)) return;
      const x = Math.max(1, Math.round(drag.originalX + dx));
      if (
        state.guides.some((g) => g !== guide && Math.abs(g.x - x) < 12) ||
        x === guide.x
      )
        return;
      e.preventDefault();
      if (!drag.moved) {
        drag.redoBefore = redoHistory;
        checkpoint();
        drag.moved = true;
      }
      guide.x = x;
      document.querySelector(`[data-guide-id="${guide.id}"]`).style.left =
        x - 9 + "px";
    });
    document.addEventListener("pointerup", (e) => {
      if (guideDrag && e.pointerId === guideDrag.pointerId) finishGuideDrag();
    });
    document.addEventListener("pointercancel", (e) => {
      if (guideDrag && e.pointerId === guideDrag.pointerId)
        finishGuideDrag(true);
    });
    document.addEventListener("pointerdown", (e) => {
      if (e.target.closest("input,select,textarea")) return;
      if (e.button !== undefined && e.button !== 0) return;
      let moveRow = e.target.closest("[data-move-row]"),
        moveGraph = e.target.closest("[data-move-graph]"),
        moveNote = e.target.closest("[data-move-note]"),
        token = e.target.closest("[data-token]");
      let kind, id, obj;
      if (moveNote && !e.target.closest("button")) {
        kind = "note";
        id = moveNote.dataset.moveNote;
        obj = state.notes.find((n) => n.id === id);
        selectNote(id);
      } else if (moveRow) {
        kind = "row";
        id = moveRow.dataset.moveRow;
        obj = state.rows.find((r) => r.id === id);
      } else if (moveGraph && !e.target.closest("button")) {
        kind = "graph";
        id = moveGraph.dataset.moveGraph;
        obj = state.graphs.find((g) => g.id === id);
      } else if (token) {
        let l = locate(token.dataset.token);
        if (!l) return;
        if (!l.result && l.token.type === "op") {
          kind = "operator";
          id = token.dataset.token;
        } else {
          kind = l.result ? "link" : "value";
          id = token.dataset.token;
        }
      } else return;
      if (marqueeDrag || pointerDrag) return;
      const drag = {
        kind,
        id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originalX: obj?.x || 0,
        originalY: obj?.y || 0,
        moved: false,
      };
      if (kind === "row" && selectedRows.size > 1 && selectedRows.has(id)) {
        const elements = new Map(
          Array.from(
            document.querySelectorAll("#rows .row-multi-selected"),
            (el) => [el.dataset.row, el],
          ),
        );
        drag.kind = "group";
        drag.rows = state.rows
          .filter((row) => elements.has(row.id))
          .map((row) => ({ row, element: elements.get(row.id) }));
        drag.left = Math.min(...drag.rows.map(({ row }) => row.x));
        drag.top = Math.min(...drag.rows.map(({ row }) => row.y));
      }
      pointerDrag = drag;
    });
    document.addEventListener("pointermove", (e) => {
      if (marqueeDrag && marqueeDrag.pointerId === e.pointerId) {
        updateMarquee(e);
        if (marqueeDrag.moved) e.preventDefault();
        return;
      }
      if (
        !pointerDrag ||
        pointerDrag.pointerId !== e.pointerId ||
        pointerDrag.cancelled
      )
        return;
      let dx = e.clientX - pointerDrag.startX,
        dy = e.clientY - pointerDrag.startY;
      if (!pointerDrag.moved && Math.hypot(dx, dy) < 6) return;
      if (pointerDrag.kind === "group") {
        pointerDrag.moved = true;
        e.preventDefault();
        previewGroupMove(pointerDrag, dx, dy);
        return;
      }
      if (!pointerDrag.moved) {
        if (!selectedRows.has(pointerDrag.id) || pointerDrag.kind !== "row")
          clearRowSelection();
        pointerDrag.moved = true;
        checkpoint();
        if (
          pointerDrag.kind === "link" ||
          pointerDrag.kind === "value" ||
          pointerDrag.kind === "operator"
        ) {
          let source = locate(pointerDrag.id);
          let ghost = document.createElement("div");
          ghost.className = "drag-ghost";
          ghost.textContent = source.result
            ? fmt(evaluate(source.row))
            : source.token.type === "op"
              ? displayOp(source.token.value)
              : fmt(tokenValue(source.token));
          document.body.appendChild(ghost);
          pointerDrag.ghost = ghost;
        }
      }
      e.preventDefault();
      if (
        pointerDrag.kind === "link" ||
        pointerDrag.kind === "value" ||
        pointerDrag.kind === "operator"
      ) {
        pointerDrag.ghost.style.left = e.clientX + "px";
        pointerDrag.ghost.style.top = e.clientY + "px";
        let hit = insertionAt(e.clientX, e.clientY);
        if (hit) {
          if (!pointerDrag.marker) {
            pointerDrag.marker = document.createElement("div");
            pointerDrag.marker.className = "insert-marker";
            document.body.appendChild(pointerDrag.marker);
          }
          pointerDrag.marker.style.left = hit.left + "px";
          pointerDrag.marker.style.top = hit.top + "px";
          pointerDrag.marker.style.height = hit.height + "px";
        } else clearInsertMarker(pointerDrag);
        let surface = $("#surface");
        if (surface.getBoundingClientRect) {
          let x = e.clientX - surface.getBoundingClientRect().left - 30;
          $("#alignment-guide").classList.toggle(
            "show",
            x <= LEFT_SINGLE + SNAP_DISTANCE,
          );
        }
      } else {
        let obj = moveObject(
          pointerDrag.kind,
          pointerDrag.id,
          pointerDrag.originalX + dx,
          pointerDrag.originalY + dy,
        );
        let guide = $("#alignment-guide"),
          rawX = pointerDrag.originalX + dx,
          prev =
            pointerDrag.kind === "row" && obj && !obj.standalone
              ? previousRow(obj, obj.y)
              : null,
          aligned =
            pointerDrag.kind === "row" &&
            obj &&
            ((prev && Math.abs(rawX - prev.x) <= SNAP_DISTANCE) ||
              obj.x === (obj.standalone ? LEFT_SINGLE : LEFT_ROW));
        if (aligned)
          guide.style.left = obj.x + (obj.standalone ? 8 : 36) + "px";
        guide.classList.toggle("show", !!aligned);
        let el =
          pointerDrag.kind === "note"
            ? document.querySelector(`[data-note="${pointerDrag.id}"]`)
            : pointerDrag.kind === "row"
              ? document.querySelector(`[data-row="${pointerDrag.id}"]`)
              : document.querySelector(`[data-move-graph="${pointerDrag.id}"]`)
                  ?.parentElement;
        if (el) {
          el._markup = null;
          el.style.left = obj.x + "px";
          el.style.top = obj.y + "px";
        }
        scheduleLinks();
      }
    });
    document.addEventListener("pointerup", (e) => {
      if (marqueeDrag && marqueeDrag.pointerId === e.pointerId) {
        if (marqueeDrag.moved) {
          updateMarquee(e);
          suppressDragClick();
        }
        finishMarquee(true);
        return;
      }
      if (!pointerDrag || pointerDrag.pointerId !== e.pointerId) return;
      let d = pointerDrag;
      pointerDrag = null;
      if (d.kind === "group") {
        if (d.moved) {
          suppressDragClick();
          if (!d.cancelled)
            previewGroupMove(d, e.clientX - d.startX, e.clientY - d.startY);
        }
        finishGroupMove(d, true);
        return;
      }
      $("#alignment-guide").classList.remove("show");
      if (!d.moved) return;
      suppressClick = true;
      if (d.kind === "link" || d.kind === "value" || d.kind === "operator") {
        d.ghost?.remove();
        clearInsertMarker(d);
        let hit = insertionAt(e.clientX, e.clientY),
          rect = $("#surface").getBoundingClientRect();
        let x = e.clientX - rect.left,
          y = e.clientY - rect.top;
        if (hit) {
          let success =
            d.kind === "link"
              ? insertLinked(d.id, hit.rowId, hit.index)
              : moveData(d.id, hit.rowId, hit.index);
          if (!success) {
            cancelCheckpoint();
            toast(tr("无法插入：这会形成循环引用"));
          }
        } else if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
          if (d.kind === "link")
            dropLinked(d.id, Math.max(0, x - 30), Math.max(0, y - 30));
          else
            moveData(d.id, null, 0, {
              x: Math.max(0, x - 30),
              y: Math.max(0, y - 30),
            });
        } else cancelCheckpoint();
      }
      commit();
      setTimeout(() => (suppressClick = false), 0);
    });
    document.addEventListener("pointercancel", (e) => {
      if (marqueeDrag && marqueeDrag.pointerId === e.pointerId) {
        finishMarquee();
        return;
      }
      if (!pointerDrag || pointerDrag.pointerId !== e.pointerId) return;
      if (pointerDrag.kind === "group") {
        finishGroupMove(pointerDrag, false);
        pointerDrag = null;
        return;
      }
      if (pointerDrag?.ghost) pointerDrag.ghost.remove();
      if (pointerDrag) clearInsertMarker(pointerDrag);
      if (pointerDrag?.moved && history.length) cancelCheckpoint(true);
      pointerDrag = null;
      $("#alignment-guide").classList.remove("show");
      render();
    });
    document.addEventListener("contextmenu", (e) => {
      if (e.target.closest("input,textarea,select")) return;
      let item = e.target.closest("[data-canvas]");
      if (item) {
        if (!workspace.canvases.some((c) => c.id === item.dataset.canvas))
          return;
        e.preventDefault();
        dismissContext();
        canvasListTarget = item.dataset.canvas;
        let menu = $("#canvas-list-menu");
        menu.style.left =
          Math.max(4, Math.min(e.clientX, (window.innerWidth || 1024) - 184)) +
          "px";
        menu.style.top =
          Math.max(4, Math.min(e.clientY, (window.innerHeight || 768) - 104)) +
          "px";
        menu.style.display = "flex";
        return;
      }
      canvasListTarget = null;
      $("#canvas-list-menu").style.display = "none";
      let noteEl = e.target.closest("[data-note]");
      if (noteEl) {
        e.preventDefault();
        selectNote(noteEl.dataset.note);
        let point = canvasPoint(e, $("#canvas"));
        contextMenu = { noteId: noteEl.dataset.note, x: point.x, y: point.y };
        contextVisible = true;
        renderInfo();
        return;
      }
      let rowEl = e.target.closest("[data-row]");
      if (!rowEl) {
        if (!isCanvasBackground(e.target)) return;
        e.preventDefault();
        if (draft && !draft.commit()) return;
        let point = canvasPoint(e, $("#canvas"));
        contextMenu = { canvas: true, x: point.x, y: point.y };
        contextVisible = true;
        renderInfo();
        return;
      }
      let r = state.rows.find((row) => row.id === rowEl.dataset.row);
      if (!r) return;
      e.preventDefault();
      if (selectedRows.size > 1 && selectedRows.has(r.id)) {
        const point = canvasPoint(e, $("#canvas"));
        contextMenu = { group: true, x: point.x, y: point.y };
        contextVisible = true;
        renderInfo();
        return;
      }
      clearRowSelection();
      let tokenEl = e.target.closest("[data-token]"),
        l = tokenEl && locate(tokenEl.dataset.token);
      if (l && (l.result || l.token.type !== "op"))
        selectToken(tokenEl.dataset.token);
      else {
        state.selected = null;
        state.activeRow = r.id;
        document
          .querySelectorAll("[data-token]")
          .forEach((el) => el.classList.remove("selected"));
        document
          .querySelectorAll(".calc-row")
          .forEach((el) =>
            el.classList.toggle("row-active", el.dataset.row === r.id),
          );
        save();
      }
      let point = canvasPoint(e, $("#canvas"));
      contextMenu = {
        rowId: r.id,
        tokenId: l ? tokenEl.dataset.token : null,
        x: point.x,
        y: point.y,
      };
      contextVisible = true;
      renderInfo();
    });
    document.addEventListener("click", (e) => {
      let listAction = e.target.closest("[data-list-action]");
      if (listAction && canvasListTarget) {
        let id = canvasListTarget;
        canvasListTarget = null;
        $("#canvas-list-menu").style.display = "none";
        if (listAction.dataset.listAction === "rename") renameCanvasDialog(id);
        else if (listAction.dataset.listAction === "delete")
          deleteCanvasDialog(id);
        return;
      }
      canvasListTarget = null;
      $("#canvas-list-menu").style.display = "none";
      if (suppressClick) {
        suppressClick = false;
        e.preventDefault();
        return;
      }
      let guideDelete = e.target.closest("[data-guide-delete]");
      if (guideDelete) {
        deleteGuide(guideDelete.dataset.guideDelete);
        return;
      }
      if (e.target.closest("[data-move-guide]")) return;
      let noteEdit = e.target.closest("[data-note-edit]"),
        noteDelete = e.target.closest("[data-note-delete]");
      if (noteEdit) {
        editNote(noteEdit.dataset.noteEdit);
        return;
      }
      if (noteDelete) {
        deleteNote(noteDelete.dataset.noteDelete);
        return;
      }
      let a = e.target.closest("[data-action]");
      if (a) {
        dismissContext();
        action(a.dataset.action, a);
        return;
      }
      let tokenDelete = e.target.closest("[data-context-token-delete]");
      if (tokenDelete) {
        deleteToken(tokenDelete.dataset.contextTokenDelete);
        return;
      }
      if (e.target.closest("[data-context-delete-selection]")) {
        if (contextMenu?.group && selectedRows.size > 1)
          deleteRows(selectedRows);
        return;
      }
      let rowDelete = e.target.closest("[data-context-delete]");
      if (rowDelete) {
        deleteRow(rowDelete.dataset.contextDelete);
        return;
      }
      dismissContext();
      let note = e.target.closest("[data-note]");
      if (note) {
        selectNote(note.dataset.note);
        return;
      }
      let canvasItem = e.target.closest("[data-canvas]");
      if (canvasItem) {
        switchCanvas(canvasItem.dataset.canvas);
        return;
      }
      let gd = e.target.closest("[data-graph-delete]");
      if (gd) {
        checkpoint();
        state.graphs = state.graphs.filter(
          (g) => g.id !== gd.dataset.graphDelete,
        );
        commit();
        return;
      }
      let token = e.target.closest("[data-token]");
      if (token) {
        selectToken(token.dataset.token);
        return;
      }
      if (e.target === $("#modal")) {
        close();
        return;
      }
      if (isCanvasBackground(e.target)) {
        contextVisible = false;
        renderInfo();
        let point = canvasPoint(e, $("#canvas"));
        if (guideMode) {
          addGuide(point.x);
          return;
        }
        if (noteMode) {
          editNote(null, point);
          return;
        }
        let pos = draftPosition(point);
        createDraft(pos.x, pos.y);
      }
    });
    document.addEventListener("dblclick", (e) => {
      if (e.target.matches("input,textarea") || e.target.closest(".note-tools"))
        return;
      let noteHandle = e.target.closest("[data-move-note]");
      if (noteHandle) {
        e.preventDefault();
        alignCanvasItem("note", noteHandle.dataset.moveNote);
        return;
      }
      let note = e.target.closest("[data-note]");
      if (note) {
        e.preventDefault();
        editNote(
          note.dataset.note,
          undefined,
          !!e.target.closest(".note-title"),
        );
        return;
      }
      let label = e.target.closest(".token-label");
      if (label) {
        let token = label.closest(".token-wrap")?.querySelector("[data-token]"),
          l = token && locate(token.dataset.token);
        if (l && (l.result || l.token.type !== "op")) {
          e.preventDefault();
          selectToken(token.dataset.token);
          editOneLabel();
        }
        return;
      }
      let handle = e.target.closest(".drag[data-move-row]");
      if (handle) {
        e.preventDefault();
        alignRow(handle.dataset.moveRow);
        return;
      }
      let token = e.target.closest("[data-token]");
      if (!token) return;
      e.preventDefault();
      selectToken(token.dataset.token);
      editInline(token.dataset.token, token);
    });
    document.addEventListener("keydown", (e) => {
      if (
        e.target.id !== "ai-text" ||
        e.key !== "Enter" ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.altKey
      )
        return;
      const modified = e.ctrlKey || e.metaKey;
      if (workspace.aiEnterToSend === true) {
        if (modified) {
          e.preventDefault();
          let input = e.target;
          input.setRangeText(
            "\n",
            input.selectionStart,
            input.selectionEnd,
            "end",
          );
          input.dispatchEvent(new Event("input", { bubbles: true }));
        } else if (!e.shiftKey) {
          e.preventDefault();
          aiGenerate();
        }
      } else if (modified && !e.shiftKey) {
        e.preventDefault();
        aiGenerate();
      }
    });
    document.addEventListener("focusin", (e) => {
      if (e.target.dataset.labelToken) {
        e.target.dataset.original = e.target.value;
        delete e.target.dataset.changed;
      }
    });
    document.addEventListener("input", (e) => {
      let id = e.target.dataset.labelToken;
      if (!id) return;
      let l = locate(id);
      if (!l) return;
      if (!e.target.dataset.changed) {
        checkpoint();
        e.target.dataset.changed = "1";
      }
      updateLabel(id, e.target.value);
      syncLabelInputs(id, e.target.value, e.target);
      save();
    });
    document.addEventListener("change", (e) => {
      if (e.target.dataset.graph) {
        let g = state.graphs.find((g) => g.id === e.target.dataset.graph);
        let value = Number(e.target.value);
        if (!g) return;
        const field = e.target.dataset.field,
          next = { ...g, [field]: value };
        if (
          !e.target.value.trim() ||
          !Number.isFinite(value) ||
          next.min >= next.max ||
          next.ymin >= next.ymax
        ) {
          e.target.value = g[field];
          toast(tr("请输入有效范围，下限应小于上限"));
          return;
        }
        if (g[field] !== value) {
          checkpoint();
          g[field] = value;
          commit();
        }
      }
    });
    function labelsInVisualOrder() {
      let inputs = Array.from(
        document.querySelectorAll("#surface input[data-label-token]"),
      );
      if (inputs.some((el) => typeof el.getBoundingClientRect !== "function"))
        return inputs;
      let positions = inputs
        .map((el, i) => {
          let r = el.getBoundingClientRect();
          return { el, i, top: r.top, left: r.left };
        })
        .sort((a, b) => a.top - b.top || a.left - b.left || a.i - b.i);
      let groups = [];
      for (const item of positions) {
        let group = groups.at(-1);
        if (!group || item.top - group.top > 12) {
          group = { top: item.top, items: [] };
          groups.push(group);
        }
        group.items.push(item);
      }
      return groups.flatMap((group) =>
        group.items
          .sort((a, b) => a.left - b.left || a.top - b.top || a.i - b.i)
          .map((item) => item.el),
      );
    }
    document.addEventListener("keydown", (e) => {
      if (labelMode && e.target.dataset.labelToken && !e.isComposing) {
        if (e.key === "Tab") {
          let inputs = labelsInVisualOrder(),
            index = inputs.indexOf(e.target);
          if (index >= 0 && inputs.length) {
            e.preventDefault();
            let next =
              inputs[
                (index + (e.shiftKey ? -1 : 1) + inputs.length) % inputs.length
              ];
            next.focus();
            next.select();
          }
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          labelMode = false;
          render();
          return;
        }
      }
      if (e.key === "Escape" && sliderDraft) {
        e.preventDefault();
        action("cancel-slider");
        return;
      }
      if (e.target.matches("input,select,textarea")) return;
      if (e.key === "Escape" && guideMode) {
        e.preventDefault();
        setGuideMode(false);
        return;
      }
      if (e.key === "Escape" && noteMode) {
        e.preventDefault();
        setNoteMode(false);
        return;
      }
      if (e.key === "Escape" && canvasListTarget) {
        e.preventDefault();
        canvasListTarget = null;
        $("#canvas-list-menu").style.display = "none";
        return;
      }
      if (e.key === "Escape" && contextVisible) {
        e.preventDefault();
        dismissContext();
        return;
      }
      if (e.key === "Escape" && !$("#modal").classList.contains("hidden")) {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (marqueeDrag?.moved) {
          marqueeDrag.cancelled = true;
          $("#selection-box").hidden = true;
          showRowSelection();
          return;
        }
        if (pointerDrag && pointerDrag.kind !== "group") {
          const drag = pointerDrag;
          pointerDrag = null;
          drag.ghost?.remove();
          clearInsertMarker(drag);
          if (drag.moved) {
            cancelCheckpoint(true);
            suppressDragClick();
          }
          $("#alignment-guide").classList.remove("show");
          render();
          return;
        }
        if (pointerDrag?.kind === "group" && pointerDrag.moved) {
          pointerDrag.cancelled = true;
          finishGroupMove(pointerDrag, false);
          return;
        }
        clearRowSelection();
        selectedNoteId = null;
        state.selected = null;
        state.activeRow = null;
        e.target.blur?.();
        render();
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")
      ) {
        e.preventDefault();
        if (e.shiftKey || e.key.toLowerCase() === "y") redo();
        else undo();
        return;
      }
      if (!$("#modal").classList.contains("hidden")) {
        if (e.key === "Escape") close();
        if (e.key === "Enter" && $("#label-input")) action("save-label");
        return;
      }
      if (e.target.matches("input,select")) return;
      if (guideMode) {
        let guide = e.target.closest("[data-guide-id]");
        if (guide && (e.key === "Delete" || e.key === "Backspace")) {
          e.preventDefault();
          deleteGuide(guide.dataset.guideId);
        }
        return;
      }
      if (selectedNoteId) {
        if (e.target.closest(".note-tools")) return;
        if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault();
          deleteNote(selectedNoteId);
        }
        return;
      }
      if (selectedRows.size && (e.key === "Backspace" || e.key === "Delete")) {
        e.preventDefault();
        return;
      }
      if ((e.key === "Backspace" || e.key === "Delete") && state.selected) {
        e.preventDefault();
        let l = selected();
        if (l && !l.result) {
          keyboardEdit(e, () => {
            if (e.key === "Delete") deleteToken(l.token.id, true);
            else backspaceSelected();
          });
        }
        return;
      }
      let key =
        { "*": "×", "/": "÷", Enter: "=", Backspace: "back" }[e.key] || e.key;
      if (
        /^[0-9.+\-()%!]$/.test(key) ||
        ["×", "÷", "=", "back", "clear", "^"].includes(key)
      ) {
        e.preventDefault();
        keyboardEdit(e, () => addKey(key));
      }
    });
    normalizePositions();
    if (typeof module !== "undefined")
      return {
        drawLinks,
        referenceStyle,
        sourceId,
        labelValue,
        validateWorkspace,
        insertLinked,
        moveData,
        checkpoint,
        demo,
        evaluate,
        locate,
        addKey,
        undo,
        dropLinked,
        moveObject,
        parseExpression,
        createCanvas,
        switchCanvas,
        renameCanvas,
        deleteCurrentCanvas,
        action,
        editInline,
        createDraft,
        saveOneLabel,
        selectToken,
        snapLeft,
        getWorkspace: () => workspace,
        getActive: () => activeCanvas,
        getState: () => state,
        getLabelMode: () => labelMode,
        setState: (s) => (state = s),
        render: commit,
      };
    syncRemote = (next, changed) => {
      if (importing) return false;
      const active = next.canvases.find((c) => c.id === activeCanvas.id);
      const unchanged = active && !changed.has(active.id);
      const busy =
        guideDrag ||
        pointerDrag ||
        marqueeDrag ||
        inlineEdit ||
        sliderDraft ||
        draft ||
        noteEditor ||
        document.activeElement?.matches("input,textarea,select") ||
        !$("#modal").classList.contains("hidden");
      if (
        busy &&
        (!unchanged ||
          (changed.has(canvasDialogId) &&
            !$("#modal").classList.contains("hidden")))
      )
        return false;
      if (unchanged) {
        for (const id of changed) {
          histories.delete(id);
          conversations.delete(id);
        }
        next.canvases[next.canvases.indexOf(active)] = activeCanvas;
        next.activeId = active.id;
        workspace = next;
        renderCanvasList();
        syncAiSendHint();
      } else {
        resetWorkspace(next, active?.id);
        toast(tr("已同步另一页的修改"));
      }
      return true;
    };
    XishuLocale.onChange(() => {
      engine = null;
      charts.clear();
      notify(...lastNotice);
      $("#toast").classList.remove("show");
      render();
      renderNoteButton();
      if (!$("#ai-panel").hidden) aiRender();
      draft?.refreshLanguage();
    });
    $("#rescue-import").onclick = settings;
    $("#emergency-export").onclick = () => exportWorkspace();
    $("#download-original").onclick = () => {
      const raw = store.raw();
      if (raw != null)
        downloadBlob(
          new Blob([raw], { type: "application/json" }),
          tr("矽数-原始存储.json"),
        );
      else toast(tr("没有可下载的原始记录"));
    };
    $("#retry-save").onclick = async () => {
      try {
        await store.retry(workspace);
        toast(tr("保存成功"));
      } catch (e) {
        toast(e.message);
      }
    };
    $("#reload-latest").onclick = () => {
      if (
        !store.dirty() ||
        confirm(tr("已导出本页修改吗？重新载入会丢弃本页未保存的修改。"))
      ) {
        allowReload = true;
        location.reload();
      }
    };
    $("#legacy-download").onclick = () => {
      try {
        const raw = localStorage.getItem("youshu-workspaces-v2");
        if (raw)
          downloadBlob(
            new Blob(
              [
                '{"format":"youshu-workspace","version":1,"workspace":',
                raw,
                "}",
              ],
              { type: "application/json" },
            ),
            tr("矽数-旧页面稿纸.json"),
          );
      } catch (e) {
        toast(e.message);
      }
    };
    $("#legacy-close").onclick = () => {
      $("#legacy-alert").hidden = true;
      store.dismissLegacy();
    };
    let allowReload = false;
    window.addEventListener("beforeunload", (e) => {
      if (!allowReload && store.dirty()) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
    render();
    if (warnings.length) toast(warnings[0]);
    return { flush: store.flush };
  }
  if (typeof module !== "undefined") {
    module.exports = { mount, fresh };
  } else {
    XishuLocale.init();
    const store = XishuStore.create(notify, (ws, changed) =>
      syncRemote(ws, changed),
    );
    document.body.inert = true;
    window.xishuReady = store
      .load(fresh)
      .then(({ workspace, warnings }) => {
        try {
          const active = sessionStorage.getItem("xishu-active");
          if (workspace.canvases.some((c) => c.id === active))
            workspace.activeId = active;
        } catch {}
        return mount(workspace, store, warnings);
      })
      .catch((e) => {
        notify("failed", tr("加载失败 · ") + e.message);
        throw e;
      })
      .finally(() => {
        document.body.inert = false;
      });
  }
})();
