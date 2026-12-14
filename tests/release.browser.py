"""Exercise the public source link, bundled illustrations and real example import."""
from hashlib import sha256
from io import BytesIO
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import json
from pathlib import Path
import re
from zipfile import ZipFile

from playwright.sync_api import sync_playwright, expect
from browser import CHROME, ROOT

metadata = json.loads((ROOT / "package.json").read_text())
version = metadata["version"]
prefix = f"xishu-web-{version}-source"
files = json.loads((ROOT / "scripts/source-files.json").read_text())
manifest = json.loads((ROOT / "dist/web/release.json").read_text())
assert metadata["license"] == manifest["license"] == "AGPL-3.0-only"
assert version == manifest["version"]
assert len(files) == len(set(files))
license_text = (ROOT / "LICENSE").read_bytes()
assert b"GNU AFFERO GENERAL PUBLIC LICENSE" in license_text
assert b"END OF TERMS AND CONDITIONS" in license_text

# Chromium can start a second network request for a download. Serve the
# actual ZIP on loopback rather than depending on Playwright request routing.
class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT / "dist/web", **kwargs)

    def log_message(self, *args):
        pass

with ThreadingHTTPServer(("127.0.0.1", 0), Static) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 1260, "height": 790}, accept_downloads=True)
    page = ctx.new_page()
    page.set_default_timeout(6000)
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    link = page.get_by_role("link", name="下载本版本源码")
    expect(link).to_be_visible()
    expect(page.locator(".license-link")).to_be_visible()
    with page.expect_download() as event:
        link.click()
    download = event.value
    assert download.suggested_filename == prefix + ".zip"
    data = download.path().read_bytes()
    assert sha256(data).hexdigest() == manifest["hashes"]["source.zip"]
    with ZipFile(BytesIO(data)) as bundle:
        assert bundle.testzip() is None
        assert sorted(bundle.namelist()) == sorted(prefix + "/" + name for name in files)
        for path in files:
            assert bundle.read(prefix + "/" + path) == (ROOT / path).read_bytes(), path
    assert (ROOT / "dist/web/LICENSE.txt").read_bytes() == license_text
    # Check the image and backup that readers actually reach in each language.
    # Leave the Simplified Chinese backup open for the camping and garden tests.
    initial = ["1500", "900", "1440", "720", "4560", "760", "40"]
    changed = ["1500", "900", "1200", "600", "4200", "840", "-40"]
    results = page.locator(".result")
    for lang in ("en", "zh-TW", "ja", "ko", "es", "zh-CN"):
        readme = ROOT / ("README.md" if lang == "en" else f"docs/README.{lang}.md")
        text = readme.read_text()
        images = [readme.parent / src for src in re.findall(r"!\[[^\]]+\]\(([^)]+)\)", text)]
        folder = ROOT / "docs/images"
        localized = folder if lang == "zh-CN" else folder / lang
        assert images[0] == localized / "trip.gif", lang
        gif = images[0].read_bytes()
        assert gif.startswith(b"GIF89a") and b"NETSCAPE2.0\x03\x01\x00\x00" in gif, lang
        assert len(gif) <= 1_500_000, lang
        screenshots = {localized / f"{name}.png" for name in ("budget", "menu", "slider", "area")}
        assert screenshots | {folder / "spanish.png"} <= set(images), lang
        for image in images[1:]:
            assert image.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), image

        sample = ROOT / "docs" / ("examples.json" if lang == "zh-CN" else f"examples.{lang}.json")
        assert f"]({sample.relative_to(readme.parent).as_posix()})" in text, lang
        workspace = json.loads(sample.read_text())["workspace"]
        assert workspace["activeId"] == "trip"
        assert [canvas["id"] for canvas in workspace["canvases"]] == ["trip", "camp", "garden"]
        page.select_option("#language", lang)
        page.locator("[data-action=settings]").click()
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("#workspace-file").set_input_files(sample)
        expect(page.locator("#canvas-title")).to_have_text(workspace["canvases"][0]["name"])
        expect(results).to_have_text(initial)
        travelers = page.locator("[data-token=travelers]")
        travelers.click()
        expect(page.locator("#links path")).to_have_count(3)
        travelers.dblclick()
        editor = page.locator(".inline-number")
        expect(editor).to_have_value("6")
        editor.fill("5")
        expect(results).to_have_text(changed)
        editor.press("Enter")
        expect(editor).to_have_count(0)
        expect(results).to_have_text(changed)
        page.keyboard.press("Control+z")
        expect(results).to_have_text(initial)

    page.locator("[data-canvas=camp]").click()
    expect(page.locator(".result")).to_have_text(["510", "480", "1200", "200"])
    page.select_option("#language", "es")
    expect(page.locator(".sheet-head [data-action=insert-note]")).to_have_text("Añadir nota")
    expect(page.locator("#canvas-title")).to_have_text("周末露营预算")
    expect(page.locator(".note-title").first).to_have_text("周六出发 · 一晚")
    page.select_option("#language", "zh-CN")
    page.locator("[data-token=meal]").click(button="right")
    page.locator("[data-action=slider]").click()
    page.locator("#edit-number").fill("105")
    expect(page.locator(".result")).to_have_text(["630", "480", "1320", "220"])
    page.keyboard.press("Escape")
    page.locator("[data-canvas=garden]").click()
    expect(page.locator(".result")).to_have_text(["12", "96"])
    expect(page.locator(".graph-card")).to_be_visible()
    page.locator("[data-token=length]").dblclick()
    page.locator(".inline-number").fill("10")
    page.locator(".inline-number").press("Enter")
    expect(page.locator(".result")).to_have_text(["10", "100"])
    for width in [320, 390, 768, 1024, 1440]:
        page.set_viewport_size({"width": width, "height": 830})
        expect(link).to_be_in_viewport()
        assert page.locator(".top-actions").evaluate("(bar) => bar.getBoundingClientRect().right <= innerWidth+1"), width
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator("[data-action=help]").click()
    expect(page.locator(".license-notice")).to_contain_text(version)
    expect(page.locator('.license-notice a[href="LICENSE.txt"]')).to_have_count(1)
    expect(page.locator('.license-notice a[href="THIRD_PARTY_NOTICES.txt"]')).to_have_count(1)
    browser.close()
    server.shutdown()
    print("License, exact source download, responsive header, six localized guides and all three examples passed")
