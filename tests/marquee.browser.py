from browser import CHROME, URL
import json

from playwright.sync_api import expect, sync_playwright


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=CHROME,
        headless=True, args=["--no-sandbox"],
    )
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    rows = [
        {"id": f"r{i}", "resultId": f"z{i}", "resultLabel": "", "resultLinked": False,
         "x": x, "y": y, "tokens": [{"id": f"n{i}", "type": "num", "value": str(12345 + i), "label": ""}]}
        for i, (x, y) in enumerate([(70, 70), (130, 200), (680, 350), (560, 850), (740, 1000)], 1)
    ]
    state = {
        "rows": rows, "graphs": [], "notes": [{"id": "note1", "x": 330, "y": 125, "text": "说明"}],
        "settings": {"angle": "rad", "decimals": 6, "dark": False},
        "activeRow": "r1", "selected": {"rowId": "r1", "tokenId": "n1"},
    }
    page.add_init_script(f"""
        if (!localStorage.getItem('youshu-workspaces-v2'))
            localStorage.setItem('youshu-workspaces-v2', JSON.stringify(
                {{activeId:'c1',canvases:[{{id:'c1',name:'框选测试',state:{json.dumps(state)}}}]}}
            ));
    """)
    page.goto(URL)
    canvas = page.locator("#canvas")
    box = page.locator("#selection-box")
    selected = page.locator(".calc-row.row-multi-selected")

    def point(x, y):
        bounds = page.locator("#surface").bounding_box()
        return bounds["x"] + x, bounds["y"] + y

    def begin(start, end):
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=12)

    def select_rows(start, end):
        begin(point(*start), point(*end))
        page.mouse.up()

    def selected_ids():
        return selected.evaluate_all("(els) => els.map(el => el.dataset.row)")

    def positions():
        return page.locator(".calc-row").evaluate_all("(els) => els.map(el => [el.offsetLeft, el.offsetTop])")

    start, end = point(480, 280), point(135, 95)
    begin(start, end)
    expect(box).to_be_visible()
    assert selected_ids() == ["r1", "r2"], "the box should select even partially intersected rows"
    page.mouse.up()
    expect(box).to_be_hidden()
    expect(page.locator(".expression-draft,.token.selected,.note-selected")).to_have_count(0)

    begin(point(600, 300), point(940, 440))
    assert selected_ids() == ["r3"]
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(box).to_be_hidden()
    assert selected_ids() == ["r1", "r2"], "canceling a new box should keep the previous selection"

    equals = page.locator('[data-row="r2"] .equals').bounding_box()
    start = (equals["x"] + equals["width"] / 2, equals["y"] + equals["height"] / 2)
    original = positions()
    begin(start, (start[0] + 80, start[1] + 50))
    page.keyboard.press("Escape")
    page.mouse.up()
    assert positions() == original
    begin(start, (start[0] + 80, start[1] + 50))
    page.mouse.up()
    moved = positions()
    assert moved == [[150, 120], [210, 250], *original[2:]]
    page.keyboard.press("Control+z")
    assert positions() == original
    page.keyboard.press("Control+Shift+z")
    assert positions() == moved
    assert selected_ids() == ["r1", "r2"]

    page.emulate_media(media="print")
    assert selected.first.evaluate("(el) => getComputedStyle(el).backgroundColor") == "rgba(0, 0, 0, 0)"
    page.emulate_media(media="screen")
    page.keyboard.press("Escape")
    expect(selected).to_have_count(0)

    canvas.evaluate("(el) => { el.scrollTop = 720; el.scrollLeft = 100; }")
    assert canvas.evaluate("(el) => el.scrollTop > 0 && el.scrollLeft > 0")
    select_rows((515, 805), (965, 1080))
    assert selected_ids() == ["r4", "r5"]
    page.locator('[data-token="n4"]').click()
    expect(selected).to_have_count(0)
    expect(page.locator('[data-token="n4"].selected')).to_have_count(1)

    page.mouse.click(*point(460, 805))
    field = page.locator(".expression-input")
    field.fill("3 + 4")
    field.press("Enter")
    expect(page.locator(".calc-row").last.locator(".result")).to_have_text("7")

    # Arrange four selected rows in two columns, with a note and an unselected anchor.
    for row, (x, y) in zip(rows, [(120, 320), (180, 180), (680, 360), (580, 195), (100, 495)]):
        row.update(x=x, y=y)
    rows[-1]["tokens"] = [{"id": "ref5", "type": "ref", "source": "z1", "label": ""}]
    rows.append({"id": "r0", "x": 75, "y": 30, "resultId": "z0", "resultLabel": "",
                 "resultLinked": False, "tokens": []})
    state.update(
        guides=[{"id": "g1", "x": 500}], activeRow=None, selected=None,
        notes=[{"id": "note1", "x": 555, "y": 25, "text": "说明\n" * 5}],
        graphs=[{"id": "graph1", "rowId": "r1", "tokenId": "n1",
                 "x": 990, "y": 270, "min": 0, "max": 10, "ymin": -10, "ymax": 10}],
    )
    page.evaluate("(state) => seed('youshu-workspaces-v2', JSON.stringify("
                  "{activeId:'c1', canvases:[{id:'c1',name:'批量整理',state}]}))", state)
    page.reload()
    select_rows((60, 155), (930, 440))
    assert selected_ids() == ["r1", "r2", "r3", "r4"]
    original = positions()
    note = page.locator('[data-note="note1"]')
    right_start = 25 + max(105, note.evaluate("(el) => el.offsetHeight") + 30)
    page.locator('.drag[data-move-row="r3"]').dblclick()
    arranged = [[30, 240], [30, 135], [530, right_start + 105], [530, right_start], *original[4:]]
    assert positions() == arranged
    assert selected_ids() == ["r1", "r2", "r3", "r4"]
    page.keyboard.press("Control+z")
    assert positions() == original
    page.keyboard.press("Control+Shift+z")
    assert positions() == arranged

    page.locator('[data-token="n1"]').click(button="right")
    assert selected_ids() == ["r1", "r2", "r3", "r4"]
    page.once("dialog",lambda d:d.accept())
    page.get_by_role("menuitem", name="删除所选 4 条算式").click()
    assert positions() == original[4:]
    expect(note).to_be_visible()
    expect(page.locator(".graph-card")).to_have_count(0)
    expect(page.locator('[data-token="z5"]')).to_have_text("错误")
    page.keyboard.press("Control+z")
    assert positions() == arranged
    expect(page.locator(".graph-card")).to_have_count(1)
    expect(page.locator('[data-token="z5"]')).to_have_text("12346")
    page.keyboard.press("Control+Shift+z")
    assert positions() == original[4:]
    page.locator('.drag[data-move-row="r5"]').click(button="right")
    expect(page.get_by_role("menuitem", name="删除算式", exact=True)).to_be_visible()
    assert not errors, errors
    print("Marquee, grouped movement, two-column arrangement, context deletion, linked results, and undo/redo passed")
    browser.close()
