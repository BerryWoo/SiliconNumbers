// SPDX-License-Identifier: AGPL-3.0-only
// The Pages build prepends XishuExamples from the six public example backups.
globalThis.XishuDemo = (() => {
  "use strict";
  function language(supported, saved) {
    const requested = new URL(location.href).searchParams.get("lang");
    if (supported.includes(requested)) return requested;
    if (supported.includes(saved)) return saved;
    for (const tag of navigator.languages || [navigator.language]) {
      const base = tag.split("-")[0];
      if (base === "zh")
        return /-(Hant|TW|HK|MO)\b/i.test(tag) ? "zh-TW" : "zh-CN";
      if (supported.includes(base)) return base;
    }
    return "en";
  }

  function changeLanguage(lang) {
    const url = new URL(location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.set("lang", lang);
      history.replaceState(history.state, "", url);
    }
  }

  function workspace() {
    const data = JSON.parse(
      JSON.stringify(XishuExamples[XishuLocale.current()]),
    );
    // Reflow only fresh examples. Never reposition an existing drawing.
    const width = document.getElementById("canvas").clientWidth;
    const [trip, camp, garden] = data.canvases.map((c) => c.state);
    trip.notes[0].text = tr("双击人数，把 6 改成 5。每人 800 元还够吗？");
    if (width < 975) {
      const columns = width >= 795;
      const right = columns ? Math.min(475, width - 392) : 4;
      const positions = {
        "row-days": [columns ? 64 : 8, 10],
        "row-people": [columns ? 319 : 85, 10],
        "row-cap": [columns ? right + 128 : 175, 10],
        "row-each": [right, 100],
        "row-balance": [right, 190],
        "row-tickets": [4, columns ? 100 : 435],
        "row-meals": [4, columns ? 190 : 525],
        "row-lodging": [4, columns ? 280 : 615],
        "row-van": [4, columns ? 370 : 705],
        "row-total": [4, columns ? 460 : 795],
      };
      for (const row of trip.rows) [row.x, row.y] = positions[row.id];
      Object.assign(trip.notes[0], { x: right + 8, y: 285 });
      if (width < 870) {
        camp.notes.forEach((note, i) =>
          Object.assign(note, { x: 12, y: 440 + 190 * i }),
        );
        Object.assign(garden.graphs[0], { x: 12, y: 495 });
        Object.assign(garden.notes[1], { x: 12, y: 793 });
      }
    }
    return data;
  }

  function choose(dialog, close, createCanvas) {
    dialog(
      `<h2>${tr("选择一张示例画布")}</h2><p>${tr("将在新画布中打开。改动仅保存在此浏览器中。")}</p><div class="dialog-actions" id="examples"></div>`,
    );
    const choices = document.getElementById("examples");
    for (const template of workspace().canvases) {
      const button = document.createElement("button");
      button.textContent = template.name;
      button.onclick = () => {
        close();
        createCanvas(template);
      };
      choices.append(button);
    }
    choices.firstElementChild.focus();
  }

  function reset(id) {
    const { canvases } = workspace();
    return (canvases.find((c) => c.id === id) || canvases[0]).state;
  }

  return {
    prefix: "siliconnumbers-pages:",
    language,
    changeLanguage,
    workspace,
    choose,
    reset,
  };
})();
