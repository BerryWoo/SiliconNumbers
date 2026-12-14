// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  lstatSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { preparePages } from "./pages.mjs";
import { archive } from "./archive.mjs";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const { version, license } = JSON.parse(readFileSync("package.json"));
const base = "xishu-web-" + version;
const pages = process.argv.includes("--pages");
if (pages && process.argv.includes("--release"))
  throw Error("Choose one build target");
const target = pages ? "dist/pages" : "dist/web";
const sha = (data) => createHash("sha256").update(data).digest("hex");
const read = (file) => readFileSync(file, "utf8");

// Keep the public source offer independent of the host, Git history and local settings.
const sources = JSON.parse(read("scripts/source-files.json")).map((path) => {
  if (!lstatSync(path).isFile())
    throw Error("Expected a regular file: " + path);
  return [path, readFileSync(path)];
});
const zip = pages ? null : archive(base + "-source", sources);
const files = new Map();
for (const [path, data] of sources) {
  if (path.startsWith("web/") && path !== "web/index.html")
    files.set(path.slice(4), data);
}
files.set("LICENSE.txt", readFileSync("LICENSE"));
files.set("THIRD_PARTY_NOTICES.txt", readFileSync("THIRD_PARTY_NOTICES.md"));
if (zip) files.set("source.zip", zip);
const template = read("web/index.html");
const site = pages
  ? preparePages(
      files,
      sources,
      template,
      process.env.PAGES_SOURCE_REVISION || "main",
    )
  : { html: template };

const hashes = Object.fromEntries(
  Array.from(files, ([name, data]) => [name, sha(data)]),
);
const html = site.html
  .replace(
    "<head>",
    '<head><meta name="application-version" content="' + version + '">',
  )
  .replace("xishu-web-VERSION-source.zip", base + "-source.zip")
  .replace(/(src|href)="([^"?]+)(\?[^"]*)?"/g, (_, attr, path) => {
    if (path === site.source) return _;
    if (!hashes[path]) throw Error("Missing asset " + path);
    return attr + '="' + path + "?v=" + hashes[path].slice(0, 12) + '"';
  });
files.set("index.html", html);
hashes["index.html"] = sha(html);
files.set(
  "release.json",
  JSON.stringify({ version, license, hashes }, null, 2) + "\n",
);

rmSync(target, { recursive: true, force: true });
for (const [name, data] of files) {
  mkdirSync(dirname(target + "/" + name), { recursive: true });
  writeFileSync(target + "/" + name, data);
}

if (process.argv.includes("--release")) {
  const deploy = [
    ...Array.from(files, ([name, data]) => ["web/" + name, data]),
    ...sources.filter(
      ([name]) =>
        [
          "LICENSE",
          "THIRD_PARTY_NOTICES.md",
          "CHANGELOG.md",
          "ai/server.js",
          "nginx.conf",
        ].includes(name) || name.startsWith("docs/"),
    ),
    ["compose.yaml", read("compose.yaml").replace("./dist/web:", "./web:")],
    ["start.mjs", read("scripts/serve.mjs")],
    ["README.md", read("README.md")],
  ];
  const outputs = [
    [base + "-source.zip", zip],
    [base + ".zip", archive(base, deploy)],
  ];
  for (const [name, data] of outputs) writeFileSync("dist/" + name, data);
  writeFileSync(
    "dist/SHA256SUMS.txt",
    outputs.map(([name, data]) => sha(data) + "  " + name + "\n").join(""),
  );
}
