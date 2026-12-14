"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { Readable } = require("node:stream");
let handler,
  nextResponse,
  lastRequest,
  writing,
  requests = 0;
let stored = {
  "youshu-ai": { api_key: "fixture-credential" },
  other: { keep: true },
};
const fakeHttp = {
  createServer(fn) {
    handler = fn;
    return { listen() {} };
  },
};
const fakeFs = {
  mkdirSync() {},
  rmdirSync() {},
  rmSync() {},
  readFileSync() {
    return JSON.stringify(stored);
  },
  writeFileSync(path, body, options) {
    assert.equal(options.mode, 0o600);
    writing = JSON.parse(body);
  },
  renameSync(from, to) {
    assert.equal(to, "/secrets/accounts.json");
    stored = writing;
  },
};
const context = {
  require(name) {
    if (name === "http") return fakeHttp;
    if (name === "fs") return fakeFs;
    return require(name);
  },
  AbortSignal,
  AbortController,
  Buffer,
  URL,
  JSON,
  process: { env: {} },
  fetch: async (url, options) => {
    requests++;
    lastRequest = { url, options };
    return nextResponse;
  },
};
vm.runInNewContext(fs.readFileSync("server.js", "utf8"), context);
function response(status, data) {
  return { ok: status === 200, status, json: async () => data };
}
function chat(content, finish = "stop") {
  return response(200, {
    choices: [{ message: { content }, finish_reason: finish }],
  });
}
function payload() {
  return JSON.parse(lastRequest.options.body);
}
async function call(path, data, headers = {}) {
  const req = Readable.from(
    data === undefined ? [] : [Buffer.from(JSON.stringify(data))],
  );
  req.method = data === undefined ? "GET" : "POST";
  req.url = path;
  req.headers = {
    origin: "http://local",
    "x-forwarded-host": "local",
    "content-type": "application/json",
    ...headers,
  };
  const result = { headers: {} };
  const res = {
    setHeader(name, value) {
      result.headers[name] = value;
    },
    on() {},
    writeHead(code) {
      result.status = code;
    },
    end(body) {
      result.body = JSON.parse(body);
    },
  };
  await handler(req, res);
  return result;
}
(async () => {
  let result = await call("/api/settings");
  assert.equal(result.body.model, "deepseek-flash");
  assert.equal(result.body.api_endpoint, "https://api.deepseek.com");
  assert.equal(result.body.reasoning_effort, "none");
  assert.equal(result.body.api_key, undefined);

  nextResponse = chat("OK");
  result = await call("/api/test", {});
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(
    lastRequest.options.headers.Authorization,
    "Bearer fixture-credential",
  );
  assert.equal(payload().response_format, undefined);
  assert.equal(payload().thinking.type, "disabled");

  result = await call("/api/test", { api_key: "invalid with whitespace" });
  assert.equal(result.status, 400);
  nextResponse = response(401, { error: "Secret upstream diagnostic" });
  result = await call("/api/test", {});
  assert.equal(result.status, 502);
  assert.match(result.body.error, /无效/);
  assert.doesNotMatch(result.body.error, /Secret upstream/);

  const message = { text: "计算一加一" };
  for (const malformed of [
    chat("not JSON"),
    chat("null"),
    chat('{"status":"oops"}'),
    chat(""),
    chat('{"status":"answer","text":"OK"}', "length"),
  ]) {
    nextResponse = malformed;
    result = await call("/api/parse", message);
    assert.equal(result.body.code, "AI_READ_ERROR");
    assert.ok(result.headers["X-AI-Config-Revision"]);
  }
  nextResponse = chat(
    '\x60\x60\x60json\n{"status":"answer","text":"OK"}\n\x60\x60\x60',
  );
  result = await call("/api/parse", {
    ...message,
    retry: true,
    config_revision: result.headers["X-AI-Config-Revision"],
  });
  assert.equal(result.body.status, "answer");
  assert.equal(payload().response_format.type, "json_object");
  assert.equal(payload().max_tokens, 8192);
  assert.match(payload().messages[0].content, /上一次输出无法读取/);
  assert.match(payload().messages[0].content, /界面语言为简体中文/);
  for (const [language, expected] of [
    ["zh-TW", "繁體中文"],
    ["en", "English"],
    ["ja", "日本語"],
    ["ko", "한국어"],
    ["es", "Español"],
    ["unrecognized", "简体中文"],
  ]) {
    const localized = await call(
      "/api/parse",
      { ...message, retry: language === "ja" },
      { "x-xishu-language": language },
    );
    assert.equal(localized.body.status, "answer");
    const system = payload().messages[0].content;
    assert.ok(system.includes("界面语言为" + expected + "。"));
    assert.doesNotMatch(system, /简短中文标签|unrecognized/);
  }
  nextResponse = chat("", "content_filter");
  result = await call("/api/parse", message);
  assert.equal(result.body.code, undefined);
  const previousRevision = result.headers["X-AI-Config-Revision"];

  const endpoint = "https://example.test/custom/v1/responses";
  const before = requests;
  result = await call("/api/models", { api_endpoint: endpoint });
  assert.equal(result.status, 400);
  assert.equal(requests, before);
  result = await call("/api/models", {
    api_endpoint: "file:///secret",
    api_key: "custom-token",
  });
  assert.equal(result.status, 400);
  result = await call("/api/models", {
    api_endpoint: "https://example.test/v1?key=secret",
    api_key: "custom-token",
  });
  assert.equal(result.status, 400);
  result = await call(
    "/api/models",
    { api_endpoint: endpoint, api_key: "custom-token" },
    { origin: "https://different.test" },
  );
  assert.equal(result.status, 403);
  nextResponse = response(200, {
    data: [
      {
        id: "provider/model",
        name: "Model",
        supported_reasoning_efforts: ["low", "high", "invalid"],
      },
    ],
  });
  result = await call("/api/models", {
    api_endpoint: endpoint + "/",
    api_key: "custom-token",
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.models, [
    { id: "provider/model", name: "Model", efforts: ["low", "high"] },
  ]);
  assert.equal(lastRequest.url, "https://example.test/custom/v1/models");
  assert.equal(lastRequest.options.method, "GET");
  assert.equal(lastRequest.options.redirect, "error");
  assert.equal(
    lastRequest.options.headers.Authorization,
    "Bearer custom-token",
  );

  const firstRevision = (await call("/api/settings")).body.config_revision;
  assert.ok(firstRevision);
  const draft = {
    config_revision: firstRevision,
    api_endpoint: endpoint,
    api_key: "custom-token",
    model: "provider/model",
    reasoning_effort: "high",
    model_efforts: ["low", "high"],
  };
  result = await call("/api/settings", { ...draft, reasoning_effort: "max" });
  assert.equal(result.status, 400);
  result = await call("/api/settings", draft);
  assert.equal(result.status, 200);
  assert.equal(result.body.api_key, undefined);
  assert.equal(stored["youshu-ai"].api_key, "custom-token");
  assert.equal(stored["youshu-ai"].show_in_heimdall, false);
  assert.deepEqual(stored.other, { keep: true });
  assert.notEqual(result.body.config_revision, firstRevision);
  const stale = await call("/api/settings", { ...draft, model: "stale" });
  assert.equal(stale.status, 409);
  assert.equal(stored["youshu-ai"].model, "provider/model");
  assert.equal(
    (
      await call("/api/parse", {
        messages: [
          { role: "user", content: "字".repeat(12000) },
          { role: "assistant", content: "好" },
          { role: "user", content: "字".repeat(10000) },
        ],
      })
    ).status,
    413,
  );

  result = await call("/api/parse", {
    ...message,
    config_revision: previousRevision,
    retry: true,
  });
  assert.equal(result.status, 409);
  nextResponse = response(200, {
    status: "completed",
    output: [
      { type: "reasoning" },
      {
        type: "message",
        content: [
          { type: "output_text", text: '{"status":"answer","text":"2"}' },
        ],
      },
    ],
  });
  result = await call("/api/parse", message);
  assert.equal(result.body.text, "2");
  assert.equal(lastRequest.url, endpoint);
  assert.deepEqual(payload().reasoning, { effort: "high" });
  assert.equal(payload().store, false);
  assert.equal(payload().input.at(-1).content, message.text);

  const chatDraft = {
    api_endpoint: "https://proxy.test/v1/chat/completions",
    api_key: "new-key",
    model: "gpt-5.2",
    reasoning_effort: "medium",
  };
  nextResponse = chat("OK");
  result = await call("/api/test", chatDraft);
  assert.equal(result.status, 200);
  assert.equal(lastRequest.url, chatDraft.api_endpoint);
  assert.equal(payload().reasoning_effort, "medium");
  assert.equal(payload().max_completion_tokens, 2048);
  assert.equal(payload().thinking, undefined);
  assert.equal(payload().store, undefined);
  assert.equal(stored["youshu-ai"].api_key, "custom-token");
  console.log(
    "Saved configuration, model discovery, provider formats, credentials, and retryable errors passed",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
