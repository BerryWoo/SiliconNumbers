# Silicon Numbers · 矽数

**English** · [简体中文](docs/README.zh-CN.md) · [繁體中文](docs/README.zh-TW.md) · [日本語](docs/README.ja.md) · [한국어](docs/README.ko.md) · [Español](docs/README.es.md)

Silicon Numbers is a math canvas for your browser. Drag a result into another calculation to link the two.

**[Try Silicon Numbers in your browser →](https://berrywoo.github.io/SiliconNumbers/?lang=en)** · No sign-in required. Use **Examples** to open a fresh copy of the trip.

## One fewer traveler. Why does everyone pay ¥80 more?

Six friends plan a three-day trip on **¥800 each**. One drops out. Double-click **6** under **Travelers** and type **5**. That one edit recalculates five results, from the ticket bill to the budget left per person.

![Changing 6 travelers to 5 lowers the total from ¥4,560 to ¥4,200. Each person now pays ¥840 instead of ¥760, going ¥40 over budget.](docs/images/en/trip.gif)

| Trip budget | 6 travelers | 5 travelers | Change |
| --- | ---: | ---: | ---: |
| Total | ¥4,560 | ¥4,200 | −¥360 |
| Per person | ¥760 | **¥840** | +¥80 |
| Balance per person | ¥40 left | **¥40 over** | −¥80 |

The group saves ¥360 on meals (¥80 × 3 days) and one ¥120 ticket. The rental home (¥750 × 2 nights) and van (¥300 × 3 days) still cost **¥2,400**. Splitting that bill five ways raises each share from ¥400 to ¥480.

> **Importing replaces every canvas stored for this site in this browser.** Export all canvases first or use a separate browser profile.

Open the [three sample canvases](docs/examples.en.json) and select **Download raw file** on GitHub. In the app, choose **Settings → Import backup** and select the JSON file. The trip opens first.

## Quick start

With Node.js 22 or later and a browser that supports IndexedDB, run these commands from a terminal.

```bash
git clone https://github.com/BerryWoo/SiliconNumbers.git
cd SiliconNumbers
npm start
```

Open [Silicon Numbers locally](http://127.0.0.1:4173/). The app starts in Simplified Chinese. **Select the globe at the top and choose English.** The links above switch the language of this guide independently.

Already downloaded a ZIP? Run `npm start` in the source folder with `package.json`, or `node start.mjs` in the ready-to-run folder. Both serve a local static site. If the port is busy, use `PORT=4174 npm start` or `PORT=4174 node start.mjs`. The source launcher rebuilds `dist/web/` on startup, so keep personal files elsewhere.

**Browser-only demo.** Run `npm run build:pages` and serve `dist/pages/` as a static site. It opens a travel budget in the browser’s language and includes camping and garden examples. **Examples** opens a fresh copy without replacing your work. Data stays in the browser. The demo omits the AI client and backend.

### Try it without importing anything

1. On the demo canvas, double-click **96**, enter **50** and press Enter. The first result becomes **60** and both shares update. Press Ctrl+Z or Command+Z to undo.
2. Choose **New canvas**, click a blank spot and enter `1000000000000+1`. Press Enter to get `1000000000001`. Change the angle unit and decimal places in **Settings**.
3. Drag a result to another row or right-click it and choose **Link to new expression**. Right-click a broken link to choose a new source.
4. Save a JSON backup with **Settings → Export all**. For an image, choose **Share / Export → Save PNG**.

## How much does a camping trip cost per person?

Switch to **Weekend camping** in the sample file. Six campers budget 85 yuan each for food, 480 yuan for two tents and 210 yuan for travel. Click **1200** in the third row. The line shows where the last row gets its total before dividing it by six. Each person pays **200 yuan**.

![Weekend camping budget. The selected total of 1200 feeds the last row, which divides it by six.](docs/images/en/budget.png)

### What if each camper can spend 220 yuan?

Right-click **85** in the first row, choose **Slider**, turn on **Whole numbers only** and move the slider to **105**.

| Open the slider | Preview 105 yuan per person |
| --- | --- |
| ![The menu for 85 with Slider highlighted.](docs/images/en/menu.png) | ![The slider dialog with 105 selected and Whole numbers only checked.](docs/images/en/slider.png) |

Food rises from 510 to 630 yuan. The total becomes 1320 yuan, exactly **220 yuan per person**. Select **Done** to keep the change or press Esc to cancel.

### How much garden can 40 metres of fencing enclose?

Open **Garden area**. The length and width of the rectangle must add up to 20 m. At 8 m by 12 m, the area is 96 m². Double-click **8** in the second row and change it to **10**. The width also becomes 10 m, giving the largest possible area of **100 m²**.

![Garden area in dark mode. The width feeds the area calculation and the curve peaks at a length of 10 metres.](docs/images/en/area.png)

The example includes the chart. To plot it yourself, right-click the number labelled **Length**, choose **Plot curve** and set the x-axis to 0–20 and the y-axis to 0–110. Drag the chart title to move it.

## Change the app language

The globe menu offers **English, 简体中文, 繁體中文, 日本語, 한국어 and Español**. On narrow screens only the globe is visible. The browser remembers the choice for this site. If local storage is disabled, it lasts until you leave the page.

Here the Spanish interface shows **Compartir / Exportar** and **Añadir nota**. The canvas was written in Chinese, so its labels and notes stay in Chinese. The result is still **200 yuan per person**.

![Spanish controls on a Chinese camping budget. The original text, references and results are unchanged.](docs/images/spanish.png)

- Importing a backup leaves the language preference alone. New automatic canvas names follow the interface. Custom names and names saved by older versions stay as written.
- Use a decimal point in expressions such as `12.5×2`. All six languages use the same calculation rules and references.
- When AI is enabled, the app asks the model to use the interface language for new labels, replies and follow-up questions. You can specify another language in your request. Switching languages leaves past conversations untouched.

## Optional AI service

Stop the preview server if it is using the same port. From a source checkout, run `npm run build` first. The ready-to-run package already includes the build. Start Nginx and Node with Docker Compose.

```bash
docker compose config --quiet
docker compose up -d
```

Open the same local address. In **Settings → AI settings**, enter a Chat Completions or Responses compatible endpoint, model and API key. Use **Test connection** and **Save settings**. Local calculations work without AI.

- **Check the content before sending.** Canvases live in your browser. An AI request sends the active canvas name, calculation settings, expressions, labels, selection and relevant conversation to your configured provider. The page keeps up to 20 turns in memory. Switching canvases stops generation.
- Review changes before applying them. You can undo an applied change. If the canvas, precision or angle unit changes, request a new preview. The browser allows up to three attempts within 110 seconds total. It drops the oldest complete turns first when a request is too large.
- This deployment is for personal use. It binds to loopback by default. Visitors share one configuration and there are no built-in user accounts. Restrict access if you share the service. Keep keys, real canvases and logs out of public files.
- Stop with `docker compose down`. Settings live in `/secrets/accounts.json` on the `xishu-config` volume. Deleting that volume erases the settings. When running the backend separately, set `XISHU_CONFIG` to a file path in a writable directory.
- For static hosting, serve all of `dist/web/` or the package’s `web/` directory. `release.json` lists the version and file hashes. The app uses `/api/` on the same origin.

## Migration and recovery

- Before upgrading, export a backup at the original address and close other tabs running the old version. Return in the same browser using the same protocol, host and port. Changing any of them selects different storage. Use JSON to move between devices.
- On first use, the app migrates `youshu-workspaces-v2` or `youshu-state-v1` to `xishu-documents`. It verifies the write within the transaction and keeps the original. It reports corrections to legacy decimal settings and preserves oversized workspaces so you can export canvases individually.
- Selecting or scrolling does not save a change. Separate tabs can edit separate canvases. If two edits conflict, choose **Export this tab’s copy** before **Load latest**. Save the latest copy separately and compare them. The app does not merge conflicting edits automatically.
- If you see **Unsaved**, download a copy first. For damaged data, use **Download original**. Free some space and retry, or import a valid backup in another browser. Keep site data until you have a successful export.
- Each import retains one pre-import restore point. Each canvas has up to 60 undo steps, cleared on refresh. Clearing site data also removes the restore point. Keep regular backups elsewhere.
- Before downgrading, export a fresh `youshu-workspace` version 1 JSON file. Keep the newer static files and browser data. Older releases may show the data from the original migration. Import and verify the current backup, splitting oversized workspaces in the newer version first. If the older version writes new data, export both copies before reconciling them.

## Calculation rules

The engine uses JavaScript Number. You can set the maximum number of displayed decimal places from 0 to 12. Links and curves use the underlying value. Examples include `96+20%=115.2`, `-2^2=4` and `2^3^2=512`. Factorials accept integers from 0 to 170. Empty parentheses, invalid intermediate results, circular references and results outside the supported real-number range produce errors. Verify calculations requiring arbitrary precision or fixed-point decimals with a suitable tool.

## Testing and development

Use the source package for these steps. **Source** at the top of the app downloads the matching code. The ready-to-run package also contains it at `web/source.zip`.

```bash
npm test
npm run build
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

Browser tests use Python 3.10 or later, Playwright, Chromium, synthetic canvases and mock APIs. Set `XISHU_CHROME` to use an existing Chromium executable. Run `python tests/browser.py review performance` for recovery, concurrency, AI and timing checks, or `python tests/browser.py i18n release` for language switching, layouts, examples and source downloads. `XISHU_BENCH_GATE=1` enables reference-machine limits of 50 ms median for a theme change on a 200-row canvas and 16 ms at the 95th percentile for scripting and layout over 100 drag frames.

| File | Responsibility |
| --- | --- |
| `web/i18n.js`, `web/messages.js` | Language selection, Simplified Chinese strings and five translations |
| `web/core.js` | Evaluation, reference indexing, caching, formatting and curve sampling |
| `web/model.js`, `web/storage.js` | Validation, migration, per-canvas transactions and conflict detection |
| `web/plans.js` | Validate proposed AI edits and preview them on a copy |
| `web/app.js` | Interactions, undo history, export and the AI panel |
| `ai/server.js` | Optional model integration and settings |
| `tests/`, `ai/server.test.cjs` | Calculation, browser and backend regression tests |

### Build release archives

Run `npm run release` to generate the source ZIP, ready-to-run ZIP and `SHA256SUMS.txt` in `dist/`. Update `scripts/source-files.json` whenever you add modules, dependencies, documentation or required build inputs. Check that the source matches the deployment. Exclude private settings, API keys and personal canvases.

## License

Copyright (c) 2026 Xishu Contributors

Since version 0.2.1, the web app and optional AI backend have been licensed under the [GNU Affero General Public License version 3](LICENSE) (`AGPL-3.0-only`), without warranty. If you modify the program and let users interact with it over a network, prominently offer those users free access to the corresponding source for the running version. Keep the source link current. See section 13 of the license.

Image export uses html2canvas 1.4.1. Its components retain their original licenses and copyright notices. See [third-party notices](THIRD_PARTY_NOTICES.md).

---

**English** · [简体中文](docs/README.zh-CN.md) · [繁體中文](docs/README.zh-TW.md) · [日本語](docs/README.ja.md) · [한국어](docs/README.ko.md) · [Español](docs/README.es.md)
