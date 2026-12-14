const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const elements = new Map();
const events = new Map();
function element() {
  return {
    innerHTML: "",
    style: {},
    setAttribute() {},
    classList: {
      toggle() {},
      add() {},
      remove() {},
      contains() {
        return true;
      },
    },
    addEventListener() {},
    matches() {
      return false;
    },
  };
}
const document = {
  createElement() {
    let el = element();
    el.dataset = {};
    el.listeners = {};
    el.addEventListener = (name, fn) => (el.listeners[name] = fn);
    el.focus = () => {};
    el.select = () => {};
    return el;
  },
  querySelector(s) {
    if (!elements.has(s)) elements.set(s, element());
    return elements.get(s);
  },
  querySelectorAll() {
    return [];
  },
  addEventListener(name, fn) {
    events.set(name, fn);
  },
  body: element(),
};
const store = new Map();
const context = {
  document,
  localStorage: {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, v),
  },
  navigator: {},
  window: {},
  setTimeout,
  console,
};
const path = require("node:path");
const source =
  ["messages", "i18n", "core", "model", "storage", "plans", "app"]
    .map((name) =>
      fs.readFileSync(path.join(__dirname, "../web", name + ".js"), "utf8"),
    )
    .join("\n;\n") +
  "\n;globalThis.testApi=module.exports.mount(XishuStore.legacy(module.exports.fresh),{write(change,ws){localStorage.setItem(XishuStore.legacyKey,JSON.stringify(ws))}});";
context.module = { exports: {} };
vm.runInNewContext(source, context);
const api = context.testApi;
const state = api.demo();
api.setState(state);
const [first, second, third, sine] = state.rows;
assert.equal(api.evaluate(first), 115.2, "percentage addition");
assert.equal(api.evaluate(second), 57.6, "linked result");
assert.equal(api.evaluate(third), 38.4, "second linked result");
first.tokens[0].value = "100";
assert.equal(api.evaluate(second), 60, "updates cascade through references");
assert.equal(api.evaluate(third), 40, "all dependent rows update");
assert.ok(
  Math.abs(api.evaluate(sine, { [sine.tokens[2].id]: Math.PI / 2 }) - 1) <
    1e-12,
  "graph overrides input",
);
state.settings.angle = "deg";
assert.ok(
  Math.abs(api.evaluate(sine, { [sine.tokens[2].id]: 90 }) - 1) < 1e-12,
  "degree mode",
);
api.render();
assert.ok(store.get("youshu-workspaces-v2"), "canvas persists locally");
api.addKey("+");
assert.equal(state.rows.length, 5, "operator on result creates linked row");
api.addKey("5");
assert.equal(api.evaluate(state.rows[4]), 125, "new row uses linked result");
api.undo();
assert.equal(
  api.getState().rows[4].tokens.length,
  2,
  "undo restores last edit",
);
console.log("Calculator checks passed");
const fresh = api.demo();
fresh.rows = [];
fresh.graphs = [];
fresh.activeRow = null;
fresh.selected = null;
api.setState(fresh);
for (const key of ["1", "+", "2", "×", "3", "="]) api.addKey(key);
assert.equal(api.evaluate(fresh.rows[0]), 7, "multiplication takes precedence");
api.addKey("sin");
api.addKey("9");
api.addKey("0");
api.addKey("=");
fresh.settings.angle = "deg";
assert.ok(
  Math.abs(api.evaluate(fresh.rows[1]) - 1) < 1e-12,
  "equals closes function parentheses",
);

const canvas = api.demo();
api.setState(canvas);
const sourceRow = canvas.rows[0];
const linked = api.dropLinked(sourceRow.resultId, 420, 260);
assert.equal(linked.x, 420);
assert.equal(linked.y, 260);
assert.equal(
  linked.standalone,
  true,
  "drag creates a standalone linked number",
);
assert.equal(api.evaluate(linked), 115.2);
sourceRow.tokens[0].value = "100";
assert.equal(api.evaluate(linked), 120, "dragged reference remains live");
api.moveObject("row", linked.id, 600, 350);
assert.equal(linked.x, 600);
assert.equal(linked.y, 350);
api.addKey("÷");
api.addKey("2");
api.addKey("=");
assert.equal(
  linked.standalone,
  false,
  "linked number can become an expression",
);
assert.equal(api.evaluate(linked), 60);
api.undo();
assert.equal(
  api.getState().rows.at(-1).x,
  600,
  "undo preserves prior canvas coordinates",
);
console.log("Freeform canvas checks passed");

const dragState = api.demo();
api.setState(dragState);
api.render();
const movedRow = dragState.rows[0];
const target = {
  closest(selector) {
    return selector === "[data-move-row]"
      ? { dataset: { moveRow: movedRow.id } }
      : null;
  },
};
events.get("pointerdown")({ button: 0, target, clientX: 100, clientY: 100 });
events.get("pointermove")({ clientX: 180, clientY: 150, preventDefault() {} });
events.get("pointerup")({ clientX: 180, clientY: 150 });
assert.equal(movedRow.x, 110, "pointer drag moves the row horizontally");
assert.equal(movedRow.y, 80, "pointer drag moves the row vertically");
api.undo();
assert.equal(api.getState().rows[0].x, 30, "drag is undoable");
console.log("Pointer drag checks passed");
const parseState = api.demo();
api.setState(parseState);
let parsed = api.parseExpression("96 + 20%");
assert.ok(parsed, "accepts a complete expression");
assert.equal(api.evaluate({ id: "typed", tokens: parsed }), 115.2);
assert.equal(
  api.evaluate({ id: "typed2", tokens: api.parseExpression("sin(pi / 2)") }),
  1,
);
assert.equal(
  api.parseExpression("1 +"),
  null,
  "strict parser rejects incomplete input",
);
const unfinished = api.parseExpression("316 -", { allowIncomplete: true });
assert.ok(unfinished, "draft parser permits a trailing operator");
assert.equal(unfinished.at(-1).value, "-");
assert.ok(Number.isNaN(api.evaluate({ id: "incomplete", tokens: unfinished })));
assert.equal(
  api.parseExpression("316 --", { allowIncomplete: true }),
  null,
  "rejects malformed incomplete input",
);
assert.equal(
  api.parseExpression("316 - nonsense", { allowIncomplete: true }),
  null,
  "rejects unrecognized content",
);
assert.equal(
  api.parseExpression("(1 + 2"),
  null,
  "rejects unbalanced parentheses",
);
assert.equal(
  api.parseExpression("1 + alert(2)"),
  null,
  "rejects unknown expressions",
);
api.render();
const oldId = api.getActive().id;
const oldFirst = api.getState().rows[0].tokens[0].value;
api.createCanvas();
assert.equal(api.getState().rows.length, 0, "new canvas starts empty");
assert.equal(
  api.getWorkspace().canvases.length,
  2,
  "new canvas is retained alongside existing canvas",
);
const secondId = api.getActive().id;
api.switchCanvas(oldId);
assert.equal(
  api.getState().rows[0].tokens[0].value,
  oldFirst,
  "switching restores prior canvas",
);
api.switchCanvas(secondId);
assert.equal(api.getState().rows.length, 0, "switching restores new canvas");
assert.equal(
  JSON.parse(store.get("youshu-workspaces-v2")).canvases.length,
  2,
  "all canvases persist",
);
console.log("Direct expression and canvas checks passed");

const inlineState = api.demo();
api.setState(inlineState);
let editor;
const numberToken = inlineState.rows[0].tokens[0];
api.editInline(numberToken.id, {
  replaceWith(el) {
    editor = el;
  },
});
editor.value = "100";
editor.listeners.input();
assert.equal(
  api.evaluate(inlineState.rows[1]),
  60,
  "inline editing updates linked results",
);
editor.listeners.keydown({ key: "Escape", preventDefault() {} });
assert.equal(numberToken.value, "96", "Escape cancels inline editing");
api.editInline(numberToken.id, {
  replaceWith(el) {
    editor = el;
  },
});
editor.value = "110";
editor.listeners.input();
editor.listeners.blur();
assert.equal(numberToken.value, "110", "blur commits inline editing");
const labelTarget = { dataset: { labelToken: numberToken.id }, value: "午餐" };
events.get("focusin")({ target: labelTarget });
events.get("input")({ target: labelTarget });
assert.equal(
  numberToken.label,
  "午餐",
  "label editing updates the number directly",
);
console.log("Inline number and label checks passed");
const expressionState = api.demo();
api.setState(expressionState);
const originalNumber = expressionState.rows[0].tokens[0];
originalNumber.label = "原标签";
api.editInline(originalNumber.id, {
  replaceWith(el) {
    editor = el;
  },
});
editor.value = "10300+55+22";
editor.listeners.input();
editor.listeners.keydown({ key: "Enter", preventDefault() {} });
assert.equal(
  api.evaluate(expressionState.rows[0]),
  12452.4,
  "inserted expression respects surrounding percentage calculation",
);
assert.equal(
  expressionState.rows[0].tokens.find((t) => t.id === originalNumber.id).label,
  "原标签",
  "original number identity and label survive",
);
assert.equal(
  api.evaluate(expressionState.rows[1]),
  6226.2,
  "dependent result updates",
);
api.undo();
assert.equal(
  api.evaluate(api.getState().rows[0]),
  115.2,
  "undo restores original expression",
);
console.log("Inline expression replacement checks passed");

const legacyStore = new Map([["youshu-state-v1", JSON.stringify(api.demo())]]);
const migrationContext = {
  document,
  localStorage: {
    getItem: (k) => legacyStore.get(k) || null,
    setItem: (k, v) => legacyStore.set(k, v),
  },
  navigator: {},
  window: {},
  setTimeout,
  console,
};
migrationContext.module = { exports: {} };
vm.runInNewContext(source, migrationContext);
assert.equal(
  migrationContext.testApi.getState().rows.length,
  4,
  "legacy canvas is migrated on first load",
);
migrationContext.testApi.render();
assert.ok(
  legacyStore.has("youshu-workspaces-v2"),
  "migrated canvas is saved in new workspace format",
);
console.log("Legacy migration checks passed");
const typedState = api.demo();
typedState.rows = [];
typedState.graphs = [];
typedState.activeRow = null;
typedState.selected = null;
api.setState(typedState);
let lastDraft;
document.createElement = () => {
  const wrap = element();
  const field = element();
  const error = element();
  field.value = "";
  field.dataset = {};
  field.listeners = {};
  field.addEventListener = (name, fn) => (field.listeners[name] = fn);
  field.focus = () => {};
  wrap.querySelector = (selector) => (selector === "input" ? field : error);
  wrap.remove = () => {};
  wrap.field = field;
  lastDraft = wrap;
  return wrap;
};
document.querySelector("#surface").appendChild = () => {};
api.createDraft(150, 90);
assert.equal(
  lastDraft.field.style.width,
  "4.5em",
  "empty input fits its Chinese placeholder",
);
lastDraft.field.value = "12 + 8";
lastDraft.field.listeners.input();
assert.equal(
  lastDraft.field.style.width,
  "7ch",
  "input width follows typed content",
);
lastDraft.field.listeners.keydown({ key: "Enter", preventDefault() {} });
assert.equal(typedState.rows.length, 1, "enter adds the expression");
assert.equal(typedState.rows[0].x, 150);
assert.equal(typedState.rows[0].y, 90);
assert.equal(api.evaluate(typedState.rows[0]), 20);
assert.ok(typedState.selected, "completed expression is selected");
api.createDraft(300, 90);
assert.equal(
  typedState.selected,
  null,
  "starting a new draft clears the previous selection",
);
assert.equal(
  typedState.activeRow,
  null,
  "starting a new draft clears the previous active row",
);
lastDraft.field.value = "12 + nonsense";
lastDraft.field.listeners.keydown({ key: "Enter", preventDefault() {} });
assert.equal(typedState.rows.length, 1, "invalid expression stays uncommitted");
const canvasBefore = api.getActive().id;
api.createCanvas();
assert.equal(
  api.getActive().id,
  canvasBefore,
  "invalid draft is preserved when creating a canvas",
);
lastDraft.field.listeners.keydown({ key: "Escape", preventDefault() {} });
console.log("Canvas expression entry checks passed");
const viewport = document.querySelector("#canvas");
viewport.getBoundingClientRect = () => ({ left: 300, top: 200 });
viewport.clientLeft = 2;
viewport.clientTop = 2;
viewport.scrollLeft = 90;
viewport.scrollTop = 130;
const emptyState = migrationContext.testApi.demo();
emptyState.rows = [];
emptyState.graphs = [];
emptyState.activeRow = null;
emptyState.selected = null;
migrationContext.testApi.setState(emptyState);
events.get("click")({
  target: {
    id: "surface",
    closest() {
      return null;
    },
  },
  clientX: 520,
  clientY: 410,
});
assert.equal(
  lastDraft.style.left,
  "273px",
  "draft accounts for viewport position and horizontal scrolling",
);
assert.equal(
  lastDraft.style.top,
  "311px",
  "draft accounts for viewport position and vertical scrolling",
);
lastDraft.field.value = "10 + 2";
lastDraft.field.listeners.keydown({ key: "Enter", preventDefault() {} });
assert.equal(
  emptyState.rows[0].x,
  273,
  "the finished expression keeps the draft position",
);
assert.equal(emptyState.rows[0].y, 311);
assert.equal(api.evaluate(emptyState.rows[0]), 12);
console.log("Scrolled canvas click positioning checks passed");
const originalCanvasId = migrationContext.testApi.getActive().id;
migrationContext.testApi.createCanvas();
const sidebar = document.querySelector("#canvas-list");
assert.match(
  sidebar.innerHTML,
  /data-canvas=/,
  "canvas list renders selectable entries",
);
assert.match(
  sidebar.innerHTML,
  /aria-current="page"/,
  "canvas list marks the active canvas",
);
events.get("click")({
  target: {
    closest(selector) {
      return selector === "[data-canvas]"
        ? { dataset: { canvas: originalCanvasId } }
        : null;
    },
  },
});
assert.equal(
  migrationContext.testApi.getActive().id,
  originalCanvasId,
  "clicking a sidebar item switches canvas",
);
assert.match(
  sidebar.innerHTML,
  /canvas-item active/,
  "sidebar reflects the selected canvas",
);
console.log("Canvas sidebar checks passed");
const mg = migrationContext.testApi;
const originalName = mg.getActive().name;
assert.equal(
  mg.renameCanvas("  午餐预算  "),
  true,
  "valid canvas name is accepted",
);
assert.equal(mg.getActive().name, "午餐预算");
assert.equal(
  document.querySelector("#canvas-title").textContent,
  "午餐预算",
  "title reflects rename",
);
assert.match(
  document.querySelector("#canvas-list").innerHTML,
  /午餐预算/,
  "sidebar reflects rename",
);
assert.equal(mg.renameCanvas("  "), false, "empty name is rejected");
assert.equal(mg.getActive().name, "午餐预算");
mg.createCanvas();
const toDelete = mg.getActive().id;
mg.action("delete-canvas");
assert.ok(
  mg.getWorkspace().canvases.some((c) => c.id === toDelete),
  "opening delete dialog preserves canvas",
);
assert.match(
  document.querySelector("#modal-content").innerHTML,
  /confirm-delete-canvas/,
  "deletion requires explicit confirmation",
);
mg.action("confirm-delete-canvas");
assert.ok(
  !mg.getWorkspace().canvases.some((c) => c.id === toDelete),
  "confirmation removes only the selected canvas",
);
assert.ok(
  mg.getWorkspace().canvases.some((c) => c.name === "午餐预算"),
  "other canvas remains available",
);
assert.ok(
  !JSON.parse(legacyStore.get("youshu-workspaces-v2")).canvases.some(
    (c) => c.id === toDelete,
  ),
  "deletion persists",
);
while (mg.getWorkspace().canvases.length > 1) mg.deleteCurrentCanvas();
mg.deleteCurrentCanvas();
assert.equal(
  mg.getWorkspace().canvases.length,
  1,
  "deleting the last canvas leaves a usable blank canvas",
);
assert.equal(mg.getState().rows.length, 0);
mg.renameCanvas("画布 2");
mg.createCanvas();
assert.equal(mg.getActive().name, "画布 1", "generated names avoid collisions");
console.log("Canvas rename and deletion checks passed");
mg.createDraft(30, 30);
lastDraft.field.value = "88+2";
lastDraft.remove = () => lastDraft.field.listeners.blur();
mg.deleteCurrentCanvas();
assert.equal(
  mg.getState().rows.length,
  0,
  "deleting a canvas does not move its pending draft to another canvas",
);
console.log("Pending draft deletion check passed");
const rightState = mg.demo();
mg.setState(rightState);
mg.render();
const rightRow = rightState.rows[0],
  rightNum = rightRow.tokens[0],
  rightOp = rightRow.tokens[1];
let nativePrevented = false;
function contextTarget(tokenId) {
  return {
    closest(selector) {
      if (selector === "[data-row]") return { dataset: { row: rightRow.id } };
      if (selector === "[data-token]" && tokenId)
        return { dataset: { token: tokenId } };
      return null;
    },
  };
}
viewport.clientWidth = 800;
viewport.clientHeight = 600;
events.get("contextmenu")({
  target: contextTarget(rightNum.id),
  clientX: 440,
  clientY: 360,
  preventDefault() {
    nativePrevented = true;
  },
});
let contextMenu = document.querySelector("#context-tools");
assert.ok(
  nativePrevented,
  "right click on a number opens the application menu",
);
assert.match(contextMenu.innerHTML, /添加标签|编辑标签/);
assert.match(contextMenu.innerHTML, /绘制曲线/);
assert.doesNotMatch(contextMenu.innerHTML, /删除算式/);
mg.saveOneLabel("费用");
assert.equal(
  rightNum.label,
  "费用",
  "label can be edited for the selected number",
);
mg.undo();
assert.equal(
  mg.getState().rows[0].tokens[0].label,
  "Lunch",
  "label change is undoable",
);
const afterLabelUndo = mg.getState();
const operatorId = afterLabelUndo.rows[0].tokens[1].id;
events.get("contextmenu")({
  target: contextTarget(operatorId),
  clientX: 440,
  clientY: 360,
  preventDefault() {},
});
assert.match(
  contextMenu.innerHTML,
  /删除运算符/,
  "right-clicking an operator offers operator deletion",
);
assert.doesNotMatch(contextMenu.innerHTML, /删除算式/);
assert.doesNotMatch(
  contextMenu.innerHTML,
  /添加标签/,
  "operators do not get numeric actions",
);
events.get("click")({
  target: {
    closest(selector) {
      return selector === "[data-context-delete]"
        ? { dataset: { contextDelete: rightRow.id } }
        : null;
    },
  },
});
assert.equal(
  mg.getState().rows.length,
  3,
  "context menu deletes the whole expression",
);
mg.undo();
assert.equal(mg.getState().rows.length, 4, "expression deletion can be undone");
const snapState = mg.getState(),
  snapRow = snapState.rows[0];
mg.moveObject("row", snapRow.id, 44, 120);
assert.equal(snapRow.x, 30, "expression snaps to left starting point");
mg.moveObject("row", snapRow.id, 120, 120);
assert.equal(
  snapRow.x,
  120,
  "expression remains freely movable outside the snap zone",
);
const snapLink = mg.dropLinked(snapRow.resultId, 65, 200);
assert.equal(
  snapLink.x,
  58,
  "standalone number snaps to the same visual content line",
);
mg.addKey("+");
assert.equal(
  snapLink.x,
  30,
  "a snapped standalone number stays aligned when it becomes an expression",
);
console.log("Right-click menu, labels and alignment checks passed");
const selectedRow = mg.getState().rows[0];
const selectedToken = selectedRow.tokens[0];
events.get("click")({
  target: {
    closest(selector) {
      return selector === "[data-token]"
        ? { dataset: { token: selectedToken.id } }
        : null;
    },
  },
});
assert.equal(
  contextMenu.style.display,
  "none",
  "left clicking a number does not show the context menu",
);
events.get("contextmenu")({
  target: {
    closest() {
      return null;
    },
  },
  clientX: 400,
  clientY: 300,
  preventDefault() {
    throw new Error(
      "native context menu should remain available outside expressions",
    );
  },
});
console.log("Left-click and browser context-menu checks passed");
const directLabelState = mg.demo();
mg.setState(directLabelState);
mg.render();
const directToken = directLabelState.rows[0].tokens[0];
mg.selectToken(directToken.id);
let inlineLabelInput;
const labelSlot = {
  replaceWith(input) {
    inlineLabelInput = input;
  },
};
const tokenAnchor = {
  closest(selector) {
    return selector === ".token-wrap"
      ? {
          querySelector(s) {
            return s === ".token-label" ? labelSlot : null;
          },
        }
      : null;
  },
};
elements.set(`[data-token="${directToken.id}"]`, tokenAnchor);
document.createElement = () => {
  const input = element();
  input.dataset = {};
  input.listeners = {};
  input.addEventListener = (name, fn) => (input.listeners[name] = fn);
  input.focus = () => {};
  input.select = () => {};
  return input;
};
const dialogBefore = document.querySelector("#modal-content").innerHTML;
mg.action("label-one");
assert.ok(
  inlineLabelInput,
  "right-click label action replaces the label above the number with an input",
);
assert.equal(
  inlineLabelInput.className,
  "token-label label-input",
  "input uses existing label editor styling",
);
assert.equal(
  document.querySelector("#modal-content").innerHTML,
  dialogBefore,
  "label editor does not open a dialog",
);
inlineLabelInput.value = "餐费";
assert.equal(
  directToken.label,
  "Lunch",
  "typing does not save before confirmation",
);
inlineLabelInput.listeners.keydown({ key: "Enter", preventDefault() {} });
assert.equal(directToken.label, "餐费", "Enter saves the inline label");
mg.action("label-one");
inlineLabelInput.value = "取消的修改";
inlineLabelInput.listeners.keydown({ key: "Escape", preventDefault() {} });
assert.equal(
  directToken.label,
  "餐费",
  "Escape cancels the inline label change",
);
console.log("Direct right-click label editing checks passed");

if (!mg.getLabelMode()) mg.action("labels");
let focused = null,
  selected = null,
  prevented = false;
const labelA = {
  dataset: { labelToken: "a" },
  matches() {
    return true;
  },
  focus() {
    focused = "a";
  },
  select() {
    selected = "a";
  },
};
const labelB = {
  dataset: { labelToken: "b" },
  matches() {
    return true;
  },
  focus() {
    focused = "b";
  },
  select() {
    selected = "b";
  },
};
document.querySelectorAll = () => [labelA, labelB];
events.get("keydown")({
  target: labelA,
  key: "Tab",
  preventDefault() {
    prevented = true;
  },
});
assert.equal(focused, "b");
assert.equal(selected, "b");
assert.ok(prevented);
events.get("keydown")({
  target: labelB,
  key: "Tab",
  shiftKey: true,
  preventDefault() {},
});
assert.equal(focused, "a", "Shift+Tab moves to previous label");
events.get("keydown")({
  target: labelA,
  key: "Enter",
  isComposing: true,
  preventDefault() {
    throw Error("IME composition must not end editing");
  },
});
assert.equal(mg.getLabelMode(), true);
events.get("keydown")({ target: labelA, key: "Enter", preventDefault() {} });
assert.equal(mg.getLabelMode(), false, "Enter completes label editing");
console.log("Label keyboard navigation checks passed");

mg.setState(mg.demo());
mg.render();
const beforeClear = JSON.stringify(mg.getState());
let preventedBlank = false;
events.get("contextmenu")({
  target: {
    id: "surface",
    closest() {
      return null;
    },
  },
  clientX: 440,
  clientY: 360,
  preventDefault() {
    preventedBlank = true;
  },
});
assert.ok(preventedBlank, "blank canvas opens the application menu");
for (const label of [
  "标签编辑",
  "重命名画布",
  "新建画布",
  "清空画布",
  "撤销",
  "重做",
])
  assert.ok(contextMenu.innerHTML.includes(label), label);
mg.action("confirm-clear");
assert.equal(mg.getState().rows.length, 0);
assert.equal(mg.getState().graphs.length, 0);
mg.action("undo");
assert.equal(
  JSON.stringify(mg.getState()),
  beforeClear,
  "undo restores the complete canvas including graphs and links",
);
mg.action("redo");
assert.equal(mg.getState().rows.length, 0, "redo clears the canvas again");
mg.action("undo");
mg.addKey("1");
const afterNewEdit = JSON.stringify(mg.getState());
mg.action("redo");
assert.equal(
  JSON.stringify(mg.getState()),
  afterNewEdit,
  "new edits discard redo history",
);
console.log("Canvas context menu, clear, undo and redo checks passed");

const backup = {
  format: "youshu-workspace",
  version: 1,
  workspace: mg.getWorkspace(),
};
assert.equal(
  mg.validateWorkspace(JSON.parse(JSON.stringify(backup))).canvases.length,
  backup.workspace.canvases.length,
  "all canvases survive backup validation",
);
assert.throws(() =>
  mg.validateWorkspace({
    format: "youshu-workspace",
    version: 1,
    workspace: { canvases: [] },
  }),
);
let malformed = JSON.parse(JSON.stringify(backup));
malformed.workspace.canvases[0].state.rows = [{ id: "invalid", tokens: null }];
assert.throws(
  () => mg.validateWorkspace(malformed),
  "invalid backups are rejected",
);
console.log("Workspace backup validation checks passed");

const insertState = mg.demo();
mg.setState(insertState);
mg.render();
const origin = insertState.rows[0],
  destination = insertState.rows[1];
destination.tokens.pop();
assert.ok(
  mg.insertLinked(origin.tokens[0].id, destination.id, 2),
  "insert reference into existing expression",
);
assert.equal(
  mg.evaluate(destination),
  1.2,
  "inserted reference computes in the existing row",
);
origin.tokens[0].value = "100";
assert.equal(mg.evaluate(destination), 1.2, "reference follows source updates");
assert.equal(
  mg.insertLinked(destination.resultId, origin.id, 1),
  false,
  "indirect circular reference is rejected",
);
assert.equal(
  mg.insertLinked(destination.resultId, destination.id, 1),
  false,
  "direct circular reference is rejected",
);
document.querySelectorAll = () => [];
mg.selectToken(destination.resultId);
let beforeEscape = JSON.stringify(mg.getState().rows);
let escPrevented = false;
events.get("keydown")({
  target: {
    dataset: {},
    matches() {
      return false;
    },
    blur() {},
  },
  key: "Escape",
  preventDefault() {
    escPrevented = true;
  },
});
assert.ok(escPrevented);
assert.equal(
  JSON.stringify(mg.getState().rows),
  beforeEscape,
  "Escape preserves expressions",
);
assert.equal(mg.getState().selected, null);
assert.equal(mg.getState().activeRow, null);
console.log("Insert linked values and Escape checks passed");

const moveState = mg.demo();
mg.setState(moveState);
mg.render();
const from = moveState.rows[0],
  to = moveState.rows[1],
  moving = from.tokens[0],
  savedId = moving.id;
mg.checkpoint();
assert.ok(mg.moveData(savedId, to.id, 2));
assert.ok(
  !from.tokens.some((t) => t.id === savedId),
  "moving removes original token",
);
assert.equal(
  to.tokens[2].id,
  savedId,
  "moving preserves the number identity and label",
);
mg.undo();
assert.equal(
  mg.getState().rows[0].tokens[0].id,
  savedId,
  "undo restores moved data",
);
const detachedState = mg.getState();
const item = detachedState.rows[0].tokens[0];
assert.ok(mg.moveData(item.id, null, 0, { x: 400, y: 300 }));
assert.equal(
  detachedState.rows.at(-1).tokens[0].id,
  item.id,
  "blank drop moves the original into a standalone row",
);
const cyclic = mg.demo();
mg.setState(cyclic);
let dependent = cyclic.rows[1].tokens[0];
assert.equal(
  mg.moveData(dependent.id, cyclic.rows[0].id, 0),
  false,
  "moving a reference cannot create a cycle",
);
console.log("Moving values checks passed");

const deletionState = mg.demo();
mg.setState(deletionState);
mg.render();
const deletionRow = deletionState.rows[0],
  numberId = deletionRow.tokens[0].id,
  operatorId2 = deletionRow.tokens[1].id;
function targetForDelete(id) {
  return {
    closest(selector) {
      if (selector === "[data-row]")
        return { dataset: { row: deletionRow.id } };
      if (selector === "[data-token]") return { dataset: { token: id } };
      return null;
    },
  };
}
function rightClickDeleteTarget(id) {
  events.get("contextmenu")({
    target: targetForDelete(id),
    clientX: 440,
    clientY: 360,
    preventDefault() {},
  });
}
function clickDeleteToken(id) {
  events.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-context-token-delete]"
          ? { dataset: { contextTokenDelete: id } }
          : null;
      },
    },
  });
}
rightClickDeleteTarget(numberId);
assert.match(contextMenu.innerHTML, /删除数字/);
assert.doesNotMatch(contextMenu.innerHTML, /删除运算符/);
clickDeleteToken(numberId);
assert.equal(
  mg.getState().rows[0].tokens.some((t) => t.id === numberId),
  false,
);
assert.equal(mg.getState().rows.length, 4);
mg.undo();
assert.equal(
  mg.getState().rows[0].tokens[0].id,
  numberId,
  "undo restores deleted number",
);
rightClickDeleteTarget(operatorId2);
assert.match(contextMenu.innerHTML, /删除运算符/);
assert.doesNotMatch(contextMenu.innerHTML, /删除数字/);
clickDeleteToken(operatorId2);
assert.equal(
  mg.getState().rows[0].tokens.some((t) => t.id === operatorId2),
  false,
);
mg.undo();
assert.equal(
  mg.getState().rows[0].tokens[1].id,
  operatorId2,
  "undo restores deleted operator",
);
console.log(
  "Context deletion of individual numbers and operators checks passed",
);

const keyboardState = mg.demo();
mg.setState(keyboardState);
mg.render();
const keyboardNumber = keyboardState.rows[0].tokens[0],
  keyboardOp = keyboardState.rows[0].tokens[1];
const keyboardTarget = {
  dataset: {},
  matches() {
    return false;
  },
  blur() {},
};
function pressKey(key) {
  let prevented = false;
  events.get("keydown")({
    target: keyboardTarget,
    key,
    preventDefault() {
      prevented = true;
    },
  });
  assert.ok(prevented);
}
mg.selectToken(keyboardNumber.id);
pressKey("Backspace");
assert.equal(
  mg.getState().rows[0].tokens[0].value,
  "9",
  "Backspace removes the last digit",
);
mg.undo();
assert.equal(mg.getState().rows[0].tokens[0].value, "96");
mg.selectToken(keyboardOp.id);
pressKey("Backspace");
assert.ok(
  !mg.getState().rows[0].tokens.some((t) => t.id === keyboardOp.id),
  "Backspace deletes selected operator",
);
mg.undo();
mg.selectToken(keyboardNumber.id);
pressKey("Delete");
assert.ok(
  !mg.getState().rows[0].tokens.some((t) => t.id === keyboardNumber.id),
  "Delete removes the selected number",
);
mg.undo();
mg.selectToken(keyboardOp.id);
pressKey("Delete");
assert.ok(
  !mg.getState().rows[0].tokens.some((t) => t.id === keyboardOp.id),
  "Delete removes the selected operator",
);
console.log("Selected token keyboard deletion checks passed");

if (!mg.getLabelMode()) mg.action("labels");
let visualFocus = "";
function visualLabel(name, left, top) {
  return {
    dataset: { labelToken: name },
    getBoundingClientRect() {
      return { left, top };
    },
    focus() {
      visualFocus = name;
    },
    select() {},
    matches() {
      return true;
    },
  };
}
const topLeft = visualLabel("top-left", 10, 20),
  topRight = visualLabel("top-right", 300, 20),
  middle = visualLabel("middle", 20, 120),
  bottom = visualLabel("bottom", 40, 220);
document.querySelectorAll = () => [bottom, topRight, middle, topLeft];
events.get("keydown")({ target: topRight, key: "Tab", preventDefault() {} });
assert.equal(
  visualFocus,
  "middle",
  "Tab follows visual rows rather than creation order",
);
events.get("keydown")({
  target: middle,
  key: "Tab",
  shiftKey: true,
  preventDefault() {},
});
assert.equal(
  visualFocus,
  "top-right",
  "Shift+Tab follows visual order in reverse",
);
events.get("keydown")({ target: topLeft, key: "Tab", preventDefault() {} });
assert.equal(
  visualFocus,
  "top-right",
  "labels in one row follow left-to-right order",
);
console.log("Visual label navigation checks passed");

const inherit = mg.demo();
mg.setState(inherit);
document.querySelectorAll = () => [];
mg.render();
const sourceResult = inherit.rows[0].resultId,
  refOne = inherit.rows[1].tokens[0].id,
  refTwo = inherit.rows[2].tokens[0].id;
mg.saveOneLabel("新的总额", refOne);
assert.equal(mg.labelValue(sourceResult), "新的总额");
assert.equal(
  mg.labelValue(refTwo),
  "新的总额",
  "editing a reference updates source and other references",
);
mg.saveOneLabel("合计", sourceResult);
assert.equal(
  mg.labelValue(refOne),
  "合计",
  "editing source updates references",
);
mg.undo();
assert.equal(mg.labelValue(refTwo), "新的总额", "undo restores shared label");
const labelInput1 = { dataset: { labelToken: refOne }, value: "输入中" },
  labelInput2 = { dataset: { labelToken: refTwo }, value: "旧值" },
  sourceInput = { dataset: { labelToken: sourceResult }, value: "旧值" };
document.querySelectorAll = () => [labelInput1, labelInput2, sourceInput];
events.get("input")({ target: labelInput1 });
assert.equal(labelInput2.value, "输入中");
assert.equal(sourceInput.value, "输入中");
assert.equal(mg.labelValue(sourceResult), "输入中");
console.log("Inherited label synchronization checks passed");

const colorState = mg.demo();
mg.setState(colorState);
document.querySelectorAll = () => [];
mg.render();
const colorSource = colorState.rows[0].resultId,
  colorRef1 = colorState.rows[1].tokens[0].id,
  colorRef2 = colorState.rows[2].tokens[0].id;
assert.equal(mg.referenceStyle(colorSource), mg.referenceStyle(colorRef1));
assert.equal(mg.referenceStyle(colorRef1), mg.referenceStyle(colorRef2));
mg.dropLinked(colorState.rows[1].resultId, 500, 500);
mg.render();
assert.notEqual(
  mg.referenceStyle(colorSource),
  mg.referenceStyle(colorState.rows[1].resultId),
  "different sources receive distinct colors",
);
assert.match(
  document.querySelector("#rows").innerHTML,
  /reference-source/,
  "source and references render with the color class",
);
console.log("Reference color grouping checks passed");

const lineState = mg.demo();
mg.setState(lineState);
document.querySelectorAll = () => [];
mg.render();
const firstSource = lineState.rows[0].resultId,
  secondSource = lineState.rows[1].resultId;
mg.dropLinked(secondSource, 500, 500);
mg.render();
const originalQuery = document.querySelector;
const surfaceNode = originalQuery("#surface"),
  svgNode = originalQuery("#links");
surfaceNode.getBoundingClientRect = () => ({ left: 0, top: 0 });
document.querySelector = (selector) =>
  selector.startsWith("[data-token=")
    ? {
        getBoundingClientRect: () => ({
          left: 10,
          top: 10,
          bottom: 30,
          width: 20,
        }),
      }
    : originalQuery(selector);
lineState.selected = { rowId: lineState.rows[0].id, tokenId: firstSource };
mg.drawLinks();
assert.equal(
  (svgNode.innerHTML.match(/<path/g) || []).length,
  2,
  "selecting source displays only its two connections",
);
lineState.selected = {
  rowId: lineState.rows[1].id,
  tokenId: lineState.rows[1].tokens[0].id,
};
mg.drawLinks();
assert.equal(
  (svgNode.innerHTML.match(/<path/g) || []).length,
  2,
  "selecting a reference displays its source group",
);
lineState.selected = null;
mg.drawLinks();
assert.equal(svgNode.innerHTML, "", "no selection hides connections");
document.querySelector = originalQuery;
console.log("Focused reference connection visibility checks passed");

const labelColorState = mg.demo();
mg.setState(labelColorState);
document.querySelectorAll = () => [];
surfaceNode.getBoundingClientRect = undefined;
if (mg.getLabelMode()) mg.action("labels");
mg.render();
const markup = document.querySelector("#rows").innerHTML;
assert.match(
  markup,
  /token-label reference-label[^>]*--ref-light:/,
  "referenced labels receive source colors",
);
assert.match(
  markup,
  /token-label \s*"\s*>Tip<\/span>/,
  "unreferenced labels retain the default color",
);
console.log("Label color markup checks passed");

const alignmentState = mg.demo();
mg.setState(alignmentState);
document.querySelectorAll = () => [];
mg.render();
const upper = alignmentState.rows[0],
  lower = alignmentState.rows[1];
upper.x = 180;
upper.y = 40;
lower.x = 330;
lower.y = 260;
alignmentState.rows[2].y = 500;
alignmentState.rows[3].y = 700;
function doubleHandle(id) {
  let prevented = false;
  events.get("dblclick")({
    target: {
      matches() {
        return false;
      },
      closest(selector) {
        return selector === ".drag[data-move-row]"
          ? { dataset: { moveRow: id } }
          : null;
      },
    },
    preventDefault() {
      prevented = true;
    },
  });
  assert.ok(prevented);
}
doubleHandle(upper.id);
assert.equal(upper.x, 30, "top row aligns left");
assert.equal(upper.y, 30, "top row aligns to the canvas top");
upper.x = 180;
doubleHandle(lower.id);
assert.equal(lower.x, 180, "double click aligns with the row above");
assert.equal(lower.y, 135, "double click sets standard spacing");
mg.undo();
assert.equal(mg.getState().rows[1].x, 330, "alignment can be undone");
assert.equal(mg.getState().rows[1].y, 260);
const movedAlignment = mg.getState();
mg.moveObject("row", movedAlignment.rows[1].id, 190, 230);
assert.equal(
  movedAlignment.rows[1].x,
  180,
  "drag near previous row snaps to its horizontal alignment",
);
console.log("Row alignment checks passed");

const typingState = mg.demo();
mg.setState(typingState);
document.querySelectorAll = () => [];
mg.render();
const typedNumber = typingState.rows[0].tokens[0];
typedNumber.value = "60";
typedNumber.label = "硬盘";
mg.selectToken(typedNumber.id);
pressKey("0");
pressKey("5");
assert.equal(
  typedNumber.value,
  "6005",
  "digits append to selected labeled number",
);
assert.equal(
  typingState.rows[0].tokens[1].value,
  "+",
  "existing expression is preserved",
);
assert.equal(
  typingState.rows[1].tokens[0].source,
  typingState.rows[0].resultId,
);
assert.equal(
  mg.evaluate(typingState.rows[1]),
  3603,
  "dependent results update",
);
mg.undo();
assert.equal(
  mg.getState().rows[0].tokens[0].value,
  "600",
  "appending a digit is undoable",
);
mg.selectToken(mg.getState().rows[0].tokens[0].id);
pressKey("×");
pressKey("2");
const edited = mg.getState().rows[0];
assert.equal(edited.tokens[1].value, "×");
assert.equal(edited.tokens[2].value, "2");
assert.equal(
  edited.tokens[3].value,
  "+",
  "operator and next number insert at selection",
);
console.log("Selected number typing checks passed");

const consecutiveState = mg.demo();
mg.setState(consecutiveState);
document.querySelectorAll = () => [];
mg.render();
const consecutiveRow = consecutiveState.rows[0],
  initialIds = consecutiveRow.tokens.map((t) => t.id);
mg.selectToken(initialIds[0]);
pressKey("Delete");
assert.equal(
  mg.getState().selected.tokenId,
  initialIds[1],
  "Delete selects the next operator",
);
pressKey("Delete");
assert.equal(
  mg.getState().selected.tokenId,
  initialIds[2],
  "repeated Delete selects the next number",
);
pressKey("Delete");
assert.equal(
  mg.getState().selected.tokenId,
  initialIds[3],
  "repeated Delete continues to next token",
);
pressKey("Delete");
assert.equal(
  mg.getState().selected,
  null,
  "deleting the last item clears selection",
);
assert.equal(mg.getState().rows[0].tokens.length, 0);
mg.undo();
assert.equal(
  mg.getState().rows[0].tokens[0].id,
  initialIds[3],
  "undo restores the last deleted item",
);
console.log("Consecutive Delete checks passed");

const initialActive = mg.getActive().id;
mg.createCanvas();
const activeId = mg.getActive().id;
assert.notEqual(initialActive, activeId);
const renameField = document.querySelector("#canvas-rename-input");
renameField.focus = () => {};
renameField.select = () => {};
renameField.addEventListener = () => {};
function listRightClick(id) {
  let prevented = false;
  events.get("contextmenu")({
    target: {
      closest(selector) {
        return selector === "[data-canvas]"
          ? { dataset: { canvas: id } }
          : null;
      },
    },
    clientX: 500,
    clientY: 300,
    preventDefault() {
      prevented = true;
    },
  });
  assert.ok(prevented);
  assert.equal(
    document.querySelector("#canvas-list-menu").style.display,
    "flex",
  );
}
function listAction(name) {
  events.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-list-action]"
          ? { dataset: { listAction: name } }
          : null;
      },
    },
  });
}
listRightClick(initialActive);
listAction("rename");
renameField.value = "非当前画布";
mg.action("confirm-rename-canvas");
assert.equal(
  mg.getWorkspace().canvases.find((c) => c.id === initialActive).name,
  "非当前画布",
);
assert.equal(
  mg.getActive().id,
  activeId,
  "renaming another canvas does not switch it",
);
listRightClick(initialActive);
listAction("delete");
assert.match(
  document.querySelector("#modal-content").innerHTML,
  /非当前画布/,
  "confirmation identifies the selected canvas",
);
mg.action("confirm-delete-canvas");
assert.ok(!mg.getWorkspace().canvases.some((c) => c.id === initialActive));
assert.equal(
  mg.getActive().id,
  activeId,
  "deleting another canvas preserves the active canvas",
);
console.log("Canvas list context menu target checks passed");
