// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
"use strict";
// Only loaded by the full, self-hosted build.
function XishuAssistant({
  plans,
  current,
  canvasTitle,
  commitDraft,
  applyChange,
  commit,
  setEnterToSend,
  copyText,
  drawLinks,
  esc,
  toast,
}) {
  const $ = (selector) => document.querySelector(selector);
  const conversations = new Map();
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
        (manualEffort ? saved?.effort_levels ?? Object.keys(effortLabels) : []);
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

  let currentAttempt = 0;
  function applySuggestion(i, action) {
    const m = aiConversation[Number(i)];
    const { activeCanvas } = current();
    if (!m?.fingerprint || m.applied || m.canvasId !== activeCanvas.id) return;
    if (!commitDraft()) return;
    const { state } = current();
    if (m.fingerprint !== plans.fingerprint(state, activeCanvas.name)) {
      toast(tr("画布内容已变化，请重新发送修改要求"));
      return;
    }
    const result = action === "ai-replace" ? m.replace : m.proposal;
    if (!result) return;
    applyChange(result);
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
    const note = typeof data.note === "string" ? data.note.slice(0, 300) : null;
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
    if (!commitDraft()) return;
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
    if (!commitDraft()) return;
    const { state, activeCanvas } = current();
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

  function syncAiSendHint() {
    let hint = $("#ai-key-hint");
    if (hint)
      hint.textContent =
        current().enterToSend === true
          ? tr("Enter 发送 · Shift / Ctrl + Enter 换行")
          : tr("Ctrl / ⌘ + Enter 发送 · Enter 换行");
  }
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
    if (current().enterToSend === true) {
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

  return {
    syncAiSendHint,
    settingsHtml() {
      return `<fieldset class="ai-settings" id="ai-config" disabled><legend>${tr("AI 配置")}</legend><label for="ai-endpoint">${tr("API 端点")}</label><input class="edit-input" id="ai-endpoint" type="url" spellcheck="false" placeholder="https://api.example.com/v1"><label for="ai-key">${tr("API 密钥")}</label><input class="edit-input" id="ai-key" type="password" autocomplete="new-password"><label for="ai-model">${tr("模型")}</label><div class="ai-model-controls"><input class="edit-input" id="ai-model" spellcheck="false" placeholder="${tr("手动输入模型 ID")}"><button type="button" id="ai-pull-models">${tr("拉取模型")}</button></div><select class="edit-input" id="ai-model-list" aria-label="${tr("选择已拉取的模型")}" hidden></select><label class="ai-effort-row" id="ai-effort-row" hidden>${tr("推理强度")}<select class="edit-input" id="ai-effort"></select></label><button type="button" class="ai-effort-manual" id="ai-effort-manual" hidden>${tr("手动指定推理强度")}</button><div class="backup-actions"><button type="button" id="ai-save-config">${tr("保存配置")}</button><button type="button" id="ai-test-config">${tr("测试连接")}</button></div><span id="ai-key-status" role="status">${tr("读取配置中…")}</span></fieldset><div class="setting-row"><label for="ai-enter-send">${tr("回车发送 AI 消息")}</label><input type="checkbox" id="ai-enter-send" ${current().enterToSend === true ? "checked" : ""}></div>`;
    },
    mountSettings() {
      mountAiConfig();
      $("#ai-enter-send").onchange = (e) => {
        setEnterToSend(e.target.checked);
        syncAiSendHint();
      };
    },
    action(a, element) {
      if (a === "ai-stop") stopAI();
      else if (a === "ai-open") aiDialog();
      else if (a === "ai-close") aiClose();
      else if (a === "ai-new") aiNew();
      else if (a === "ai-send") aiGenerate();
      else if (["ai-insert", "ai-replace", "ai-apply"].includes(a))
        applySuggestion(element?.dataset.index, a);
      else if (a === "ai-copy") aiCopy(element?.dataset.index);
    },
    leave(id, removing) {
      if (aiBusy) stopAI();
      if (!removing)
        conversations.set(id, {
          messages: aiConversation,
          text: $("#ai-text")?.value || "",
        });
    },
    enter(id) {
      const saved = conversations.get(id);
      aiConversation = saved?.messages || [];
      $("#ai-text").value = saved?.text || "";
      if (!$("#ai-panel").hidden) aiRender();
    },
    refresh() {
      if (!$("#ai-panel").hidden) aiRender();
    },
    forget(id) {
      conversations.delete(id);
    },
    reset() {
      aiController?.abort();
      aiController = null;
      aiBusy = false;
      aiConversation = [];
      conversations.clear();
    },
  };
}
