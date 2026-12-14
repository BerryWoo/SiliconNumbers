// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
// Local preview, including the self-contained Web distribution. No AI calls.
import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
const source = existsSync(new URL("./build.mjs", import.meta.url));
const dir = new URL(source ? "../dist/web/" : "./web/", import.meta.url);
if (source) await import("./build.mjs");
const root = fileURLToPath(dir);
const files = new Set([
  "index.html",
  "release.json",
  ...Object.keys(JSON.parse(readFileSync(root + "release.json")).hashes),
]);
const types = {
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  svg: "image/svg+xml",
  txt: "text/plain",
  zip: "application/zip",
  json: "application/json",
};
const port = Number(process.env.PORT || 4173);
createServer((request, response) => {
  const path = request.url.split("?")[0].slice(1) || "index.html";
  if (path.startsWith("api/")) {
    request.resume();
    response.writeHead(503, {
      "Content-Type": "application/json; charset=utf-8",
    });
    return response.end(
      JSON.stringify({
        error: "当前使用纯网页模式，启用 AI 请使用带后端的部署方式",
      }),
    );
  }
  if (!files.has(path) || !["GET", "HEAD"].includes(request.method)) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {
    "Content-Type":
      types[path.split(".").pop()] +
      (path.endsWith(".zip") ? "" : "; charset=utf-8"),
    "Cache-Control": "no-cache",
  });
  response.end(readFileSync(root + path));
}).listen(port, "127.0.0.1", () =>
  console.log("矽数 Web  http://127.0.0.1:" + port + "/"),
);
