// SPDX-License-Identifier: AGPL-3.0-only
// A separate, browser-only distribution. Use only the source manifest as input.
export function preparePages(files, sources, html, revision) {
  const inputs = new Map(sources);
  const examples = {};
  for (const lang of ["zh-CN", "zh-TW", "en", "ja", "ko", "es"]) {
    const suffix = lang === "zh-CN" ? "" : "." + lang;
    examples[lang] = JSON.parse(
      inputs.get("docs/examples" + suffix + ".json"),
    ).workspace;
  }

  files.set(
    "style.css",
    files.get("style.css") + "\n" + inputs.get("pages/demo.css"),
  );
  files.delete("assistant.js");
  files.delete("plans.js");
  files.delete("source.zip");
  files.set(".nojekyll", "\n");
  files.set(
    "demo.js",
    "const XishuExamples = " +
      JSON.stringify(examples) +
      ";\n" +
      inputs.get("pages/demo.js"),
  );

  const sections = {
    button: '<button class="outline" data-action="examples">示例</button>',
    panel: "",
    scripts: "",
  };
  for (const [name, replacement] of Object.entries(sections)) {
    const start = "<!-- assistant:" + name + " -->";
    const end = "<!-- /assistant:" + name + " -->";
    const a = html.indexOf(start),
      b = html.indexOf(end);
    if (a < 0 || b <= a) throw Error("Missing HTML section " + name);
    html = html.slice(0, a) + replacement + html.slice(b + end.length);
  }

  // The full GitHub source archive includes the build scripts and examples.
  if (!/^(main|[0-9a-f]{40})$/.test(revision))
    throw Error("Invalid Pages source revision");
  const source =
    "https://github.com/BerryWoo/SiliconNumbers/archive/" + revision + ".zip";
  html = html
    .replace('href="source.zip"', 'href="' + source + '"')
    .replace(
      '<script src="messages.js">',
      '<script src="demo.js"></script>\n    <script src="messages.js">',
    )
    .replace(
      "<head>",
      `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'">`,
    );

  if (
    !html.includes(source) ||
    /ai-panel|ai-open|assistant\.js|plans\.js/.test(html)
  )
    throw Error("Unexpected Pages template");
  for (const [name, data] of files) {
    if (
      /\bfetch\s*\(|\/api\/|api_key|api_endpoint|api\.deepseek\.com/i.test(
        data.toString(),
      )
    )
      throw Error("Unexpected backend dependency in " + name);
  }
  return { html, source };
}
