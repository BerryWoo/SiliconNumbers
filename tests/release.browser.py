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
    readme = (ROOT / "README.md").read_text()
    images = re.findall(r"!\[[^\]]+\]\((docs/images/[^)]+)\)", readme)
    assert len(set(images)) >= 5
    for name in images:
        assert (ROOT / name).read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    page.locator("[data-action=settings]").click()
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#workspace-file").set_input_files(ROOT / "docs/examples.json")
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
    print("License, exact source download, responsive header, documentation screenshots and both examples passed")
