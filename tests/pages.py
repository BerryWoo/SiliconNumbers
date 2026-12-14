"""Run after npm run build:pages. All project URLs are served from local files."""
from hashlib import sha256
import json
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect
from browser import CHROME, ROOT

SITE = "https://berrywoo.github.io/SiliconNumbers/"
DIST = ROOT / "dist/pages"
hashes = json.loads((DIST / "release.json").read_bytes())["hashes"]
files = {str(f.relative_to(DIST)) for f in DIST.rglob("*") if f.is_file()}
assert set(hashes) | {"release.json"} == files
assert {".nojekyll", "demo.js", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"} <= files
assert not {"assistant.js", "plans.js", "source.zip", "server.js"} & files
for name, digest in hashes.items():
    assert sha256((DIST / name).read_bytes()).hexdigest() == digest, name

initial = ["1500", "900", "1440", "720", "4560", "760", "40"]
changed = ["1500", "900", "1200", "600", "4200", "840", "-40"]


def check(browser, locale, lang, width, suffix=""):
    errors = []
    requests = set()

    def static(route):
        url = route.request.url.split("?")[0]
        name = url[len(SITE):] or "index.html"
        if url.startswith(SITE) and name in files and route.request.method == "GET":
            requests.add(name)
            return route.fulfill(path=DIST / name)
        errors.append("Unexpected request " + urlsplit(url).path)
        route.abort()

    page = browser.new_page(locale=locale, viewport={"width": width, "height": 860})
    page.set_default_timeout(5000)
    page.route("**/*", static)
    page.on("pageerror", lambda error: errors.append(error.message))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    page.add_init_script("""(() => {
        localStorage.setItem('youshu-workspaces-v2', 'unrelated');
        localStorage.setItem('xishu-language', 'ko');
        sessionStorage.setItem('xishu-active', 'garden');
        document.addEventListener("securitypolicyviolation", () => console.error("CSP violation"));
    })()""")
    page.goto(SITE + suffix)
    page.evaluate("async () => { await xishuReady }")
    assert {"index.html", "style.css", "app.js", "demo.js"} <= requests
    assert page.locator("html").get_attribute("lang") == lang
    assert page.locator(".source-link").get_attribute("href").startswith(
        "https://github.com/BerryWoo/SiliconNumbers/archive/")
    sample = "examples" + ("" if lang == "zh-CN" else "." + lang) + ".json"
    names = [c["name"] for c in json.loads((ROOT / "docs" / sample).read_text())["workspace"]["canvases"]]
    expect(page.locator("#canvas-title")).to_have_text(names[0])
    expect(page.locator("[data-canvas]")).to_have_count(3)
    results = page.locator(".result")
    expect(results).to_have_text(initial)
    page.locator("[data-action=settings]").click()
    expect(page.locator("#angle")).to_be_visible()
    expect(page.locator('[id^="ai-"], [data-action^="ai-"], input[type=password]')).to_have_count(0)
    page.keyboard.press("Escape")
    people = page.locator("[data-token=travelers]")
    expect(people).to_be_in_viewport()
    people.dblclick()
    page.locator(".inline-number").fill("5")
    expect(results).to_have_text(changed)
    page.locator(".inline-number").press("Enter")
    expect(page.locator("[data-token=sum-balance]")).to_be_in_viewport()
    page.keyboard.press("Control+z")
    expect(results).to_have_text(initial)
    page.keyboard.press("Control+Shift+z")
    expect(results).to_have_text(changed)
    page.evaluate("async () => {await (await xishuReady).flush()}")
    page.reload()
    page.evaluate("async () => {await xishuReady}")
    expect(results).to_have_text(changed)
    page.locator("[data-action=examples]").click()
    expect(page.locator("#examples button")).to_have_text(names)
    page.locator("#examples button").first.click()
    expect(page.locator("[data-canvas]")).to_have_count(4)
    expect(results).to_have_text(initial)
    page.locator("[data-canvas=trip]").click()
    expect(results).to_have_text(changed)
    page.locator("[data-canvas=camp]").click()
    expect(results).to_have_text(["510", "480", "1200", "200"])
    page.locator("[data-canvas=garden]").click()
    expect(results).to_have_text(["12", "96"])
    expect(page.locator(".graph-card")).to_be_visible()
    page.select_option("#language", "en" if lang != "en" else "zh-CN")
    expect(page.locator("#canvas-title")).to_have_text(names[2])
    if suffix:
        page.reload()
        page.evaluate("async () => {await xishuReady}")
        expect(page.locator("html")).to_have_attribute("lang", "en")
        expect(page.locator("#canvas-title")).to_have_text(names[2])
    if locale == "en-US":
        page.locator("[data-action=share]").click()
        with page.expect_download() as event:
            page.locator("[data-action=export-image]").click()
        assert event.value.path().read_bytes().startswith(b"\x89PNG")
        page.keyboard.press("Escape")
        page.locator("[data-action=settings]").click()
        with page.expect_download() as event:
            page.locator("[data-action=export-workspace]").click()
        assert len(json.loads(event.value.path().read_bytes())["workspace"]["canvases"]) == 4
    assert page.evaluate("localStorage.getItem('youshu-workspaces-v2')") == "unrelated"
    assert page.evaluate("localStorage.getItem('xishu-language')") == "ko"
    assert page.evaluate("sessionStorage.getItem('xishu-active')") == "garden"
    assert not errors, errors
    page.close()
    print("PASS", locale, lang, width, "local assets, calculations, examples, persistence")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox"])
    for case in [
        ("en-US", "en", 1440), ("zh-CN", "zh-CN", 390), ("zh-HK", "zh-TW", 1108),
        ("ja-JP", "ja", 768), ("ko-KR", "ko", 1280), ("es-MX", "es", 320),
        ("fr-FR", "en", 1024), ("en-GB", "zh-CN", 1366, "?lang=zh-CN"),
    ]:
        check(browser, *case)
    browser.close()
