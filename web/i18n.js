// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
"use strict";

const XishuLocale = (() => {
  const messages =
    typeof XishuMessages === "undefined"
      ? require("./messages.js")
      : XishuMessages;
  const languages = ["zh-CN", "zh-TW", "en", "ja", "ko", "es"];
  const demo = globalThis.XishuDemo;
  const preference = (demo?.prefix || "") + "xishu-language";
  let language = languages[0];
  let refresh;
  function translate(key, ...args) {
    const column = languages.indexOf(language) - 1;
    const text =
      column >= 0 && Object.hasOwn(messages, key) ? messages[key][column] : key;
    if (!args.length) return text;
    return text.replace(/\{(\d+)\}/g, (match, i) =>
      i < args.length ? String(args[i]) : match,
    );
  }

  // Bind the initial HTML only. Canvas text, editable fields and AI messages are data.
  function staticLabels() {
    const bindings = [];
    const walker = document.createTreeWalker(
      document.documentElement,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest("script, style, option")) continue;
      const original = node.data;
      const key = original.trim().replace(/\s+/g, " ");
      if (Object.hasOwn(messages, key)) {
        bindings.push(() => {
          if (node.isConnected)
            node.data =
              language === "zh-CN"
                ? original
                : original.replace(original.trim(), () => translate(key));
        });
      }
    }
    for (const attr of ["title", "aria-label", "placeholder"]) {
      for (const element of document.querySelectorAll("[" + attr + "]")) {
        const key = element.getAttribute(attr);
        if (Object.hasOwn(messages, key))
          bindings.push(() => element.setAttribute(attr, translate(key)));
      }
    }
    return () => {
      document.documentElement.lang = language;
      for (const update of bindings) update();
    };
  }

  function init() {
    const select = document.getElementById("language");
    const update = staticLabels();
    let saved;
    try {
      saved = localStorage.getItem(preference);
      if (languages.includes(saved)) language = saved;
    } catch {
      // The picker also works for the current tab if storage is disabled.
    }
    if (demo) language = demo.language(languages, saved);
    select.value = language;
    update();
    select.addEventListener("change", () => {
      if (!languages.includes(select.value) || language === select.value)
        return;
      language = select.value;
      demo?.changeLanguage(language);
      try {
        localStorage.setItem(preference, language);
      } catch {}
      update();
      refresh?.();
    });
  }

  function serviceMessage(message) {
    const status = /^AI 服务返回错误（(\d+)）$/.exec(message);
    return status
      ? translate("AI 服务返回错误（{0}）", status[1])
      : translate(message);
  }

  return {
    init,
    translate,
    serviceMessage,
    current: () => language,
    onChange: (callback) => {
      refresh = callback;
    },
  };
})();
const tr = XishuLocale.translate;
if (typeof module !== "undefined") module.exports = { XishuLocale, tr };
