from browser import CHROME, URL
import base64
import json
import struct
from playwright.sync_api import sync_playwright


KEY = 'youshu-workspaces-v2'

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=CHROME,
        headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1440, 'height':1000}, accept_downloads=True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    # Settings UI can load without contacting the real AI provider.
    page.route('**/api/settings', lambda route: route.fulfill(
        status=200, content_type='application/json', body='{"configured":true,"model":"test"}'))
    page.goto(URL)
    page.locator('[data-action="new-canvas"]').click()

    def saved():
        return page.evaluate('''async key=>{let w=await readSaved();return w.canvases.find(c=>c.id===w.activeId).state}''', KEY)

    def place(x, y):
        page.locator('.sheet-head [data-action="insert-note"]').click()
        page.locator('#canvas').click(position={'x':x, 'y':y})
        return page.locator('.note-input')

    def undo():
        page.keyboard.press('Control+z')

    def redo():
        page.keyboard.press('Control+Shift+z')

    text = '采购说明：数量已核对\n第二行：预算包含运费\n<img src=x onerror="window.noteXss=1"> & 2 < 3'
    editor = place(100, 100)
    assert page.locator('.note-title-input').input_value() == '说明'
    title = '采购计划 <b>待确认</b>'
    page.locator('.note-title-input').fill(title)
    page.locator('.note-title-input').press('Enter')
    assert editor.evaluate('e=>e===document.activeElement')
    editor.fill(text)
    editor.press('Enter')
    editor.type('下一步：确认后采购')
    editor.evaluate('e=>e.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,isComposing:true,bubbles:true,cancelable:true}))')
    assert page.locator('.note-input').count() == 1, 'IME confirmation must not finish the note'
    editor.press('Control+Enter')
    expected = text + '\n下一步：确认后采购'
    assert saved()['notes'][0]['text'] == expected
    assert saved()['notes'][0]['title'] == title
    assert page.locator('.note-title').inner_text() == title
    assert page.locator('.note-title b').count() == 0
    assert page.locator('.text-note button').count() == 0
    assert page.locator('.note-content').inner_text() == expected
    assert page.locator('.text-note img').count() == 0
    assert page.evaluate('window.noteXss') is None
    assert not saved()['rows'] and page.locator('.expression-input').count() == 0
    undo()
    assert page.locator('.text-note').count() == 0, 'creation is one undo operation'
    redo()
    assert page.locator('.note-content').inner_text() == expected
    page.locator('.note-content').dblclick()
    page.locator('.note-title-input').fill('取消的标题')
    page.locator('.note-input').fill('取消的内容')
    page.locator('[data-note-cancel]').click()
    assert saved()['notes'][0]['text'] == expected
    assert saved()['notes'][0]['title'] == title
    page.locator('.note-title').dblclick()
    assert page.locator('.note-title-input').evaluate('e=>e===document.activeElement')
    page.locator('.note-title-input').fill('Esc 也取消标题')
    page.locator('.note-input').fill('Esc 也取消')
    page.locator('.note-input').press('Escape')
    assert saved()['notes'][0]['text'] == expected
    assert saved()['notes'][0]['title'] == title
    page.locator('.note-content').click(button='right')
    page.locator('#context-tools [data-note-edit]').click()
    page.locator('.note-title-input').fill('保存的标题')
    page.locator('.note-input').fill('保存的修改\n明细说明')
    page.locator('[data-note-finish]').click()
    assert saved()['notes'][0]['text'] == '保存的修改\n明细说明'
    assert saved()['notes'][0]['title'] == '保存的标题'
    undo()
    assert saved()['notes'][0]['text'] == expected
    assert saved()['notes'][0]['title'] == title
    redo()
    assert page.locator('.text-note button').count() == 0
    page.locator('.note-title').click()
    page.keyboard.press('Enter')
    assert page.locator('.note-input').count() == 0, 'only double-click or context menu opens the editor'
    print('Title/body editing, hidden controls, literal HTML, IME, cancel and undo/redo passed')

    # Dragging changes only this object's coordinates, and supports undo.
    before = saved()['notes'][0]
    grip = page.locator('[data-move-note]').bounding_box()
    page.mouse.move(grip['x']+10, grip['y']+12)
    page.mouse.down()
    page.mouse.move(grip['x']+170, grip['y']+102, steps=12)
    page.mouse.up()
    after = saved()['notes'][0]
    assert after['x'] == before['x']+160 and after['y'] == before['y']+90
    undo()
    assert saved()['notes'][0]['x'] == before['x']
    redo()
    page.locator('[data-move-note]').dblclick()
    assert saved()['notes'][0]['x'] == 30 and saved()['notes'][0]['y'] == 30
    assert page.locator('.note-input').count() == 0, 'handle double-click arranges instead of editing'
    undo()
    assert saved()['notes'][0]['x'] == after['x'] and saved()['notes'][0]['y'] == after['y']
    page.locator('.note-content').click(button='right')
    page.locator('#context-tools [data-note-delete]').click()
    assert not saved()['notes']
    undo()
    page.locator('.note-content').click()
    page.keyboard.press('Delete')
    assert not saved()['notes']
    undo()
    # Leave an editor by changing canvases: save to the canvas being left.
    first_id = page.locator('.canvas-item.active').get_attribute('data-canvas')
    page.locator('.note-content').dblclick()
    page.locator('.note-input').fill('切换前的说明')
    page.locator('[data-action="new-canvas"]').click()
    assert not saved()['notes']
    page.locator(f'[data-canvas="{first_id}"]').click()
    assert page.locator('.note-content').inner_text() == '切换前的说明'
    page.locator('.note-content').dblclick()
    page.locator('.note-input').fill('刷新后仍保留\n中文说明')
    page.reload()
    assert page.locator('.note-content').inner_text() == '刷新后仍保留\n中文说明'
    assert saved()['notes'][0]['title'] == '保存的标题'
    print('Dragging, deletion, canvas isolation and reload persistence passed')

    # Insertion from a scrolled blank area's context menu keeps canvas coordinates.
    page.evaluate("let c=document.querySelector('#canvas');c.scrollLeft=180;c.scrollTop=180")
    offset = page.locator('#canvas').evaluate('(c)=>({x:c.scrollLeft,y:c.scrollTop})')
    page.locator('#canvas').click(button='right', position={'x':650,'y':390})
    page.locator('#context-tools [data-action="insert-note"]').click()
    page.locator('.note-input').fill('空白处插入')
    page.locator('.note-input').press('Control+Enter')
    note = saved()['notes'][-1]
    assert abs(note['x']-(650+offset['x'])) <= 1 and abs(note['y']-(390+offset['y'])) <= 1
    assert len(saved()['notes']) == 2
    assert saved()['notes'][0]['title'] == '保存的标题'
    # Empty and cancelled drafts leave no placeholder objects.
    place(500, 40).press('Escape')
    assert len(saved()['notes']) == 2
    place(500, 40).fill('   ')
    page.locator('[data-note-finish]').click()
    assert len(saved()['notes']) == 2
    page.locator('.sheet-head [data-action="insert-note"]').click()
    page.keyboard.press('Escape')
    assert page.locator('.sheet-head [data-action="insert-note"]').get_attribute('aria-pressed') == 'false'
    print('Scrolled context insertion, empty drafts and placement cancellation passed')

    # Backup roundtrip and invalid import must not discard current data.
    page.locator('[data-action="settings"]').click()
    with page.expect_download() as download:
        page.locator('[data-action="export-workspace"]').click()
    backup = json.loads(open(download.value.path()).read())
    page.locator('[data-action="clear-all"]').click()
    page.locator('[data-action="confirm-clear"]').click()
    assert not saved()['notes']
    undo()
    assert len(saved()['notes']) == 2
    page.locator('[data-action="settings"]').click()
    page.once('dialog', lambda dialog: dialog.accept())
    page.locator('#workspace-file').set_input_files({'name':'notes.json','mimeType':'application/json','buffer':json.dumps(backup).encode()})
    page.wait_for_function("document.querySelector('#toast').textContent==='画布备份已导入'")
    assert len(saved()['notes']) == 2
    invalid = json.loads(json.dumps(backup))
    next(c for c in invalid['workspace']['canvases'] if c['id']==first_id)['state']['notes'][0]['x'] = 'bad'
    page.locator('[data-action="settings"]').click()
    page.locator('#workspace-file').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':json.dumps(invalid).encode()})
    page.wait_for_function("document.querySelector('#toast').textContent.includes('文本框数据不正确')")
    assert len(saved()['notes']) == 2
    page.locator('[data-action="close"]').click()
    print('Backup roundtrip, clear/undo and validation passed')

    # Calculation continues to work beside notes without changing their contents.
    page.locator('#canvas').click(position={'x':80,'y':40})
    page.locator('.expression-input').fill('12 * 3 + 4')
    page.locator('.expression-input').press('Enter')
    assert page.locator('.result').inner_text() == '40'
    assert len(saved()['notes']) == 2

    # Arrange mixed content using the same left edge and space below tall notes.
    page.evaluate('''async key=>{let w=await readSaved(),s=w.canvases.find(c=>c.id===w.activeId).state;
      s.rows[0].x=100;s.rows[0].y=30;
      s.notes[0].x=450;s.notes[0].y=200;s.notes[0].title='项目说明';s.notes[0].text='说明正文\\n'.repeat(7);
      s.notes[1].x=500;s.notes[1].y=520;
      await seed(key,JSON.stringify(w))}''', KEY)
    page.reload()
    page.locator('[data-move-note]').first.dblclick()
    assert saved()['notes'][0]['x'] == 100 and saved()['notes'][0]['y'] == 135
    page.locator('[data-move-note]').last.dblclick()
    notes = saved()['notes']
    first_box = page.locator('.text-note').first.bounding_box()
    second_box = page.locator('.text-note').last.bounding_box()
    assert notes[1]['x'] == 100
    assert 29 <= second_box['y']-(first_box['y']+first_box['height']) <= 31
    assert page.locator('.note-input').count() == 0
    geometry = page.evaluate('''()=>{
      const note=document.querySelector('.text-note'),row=document.querySelector('.calc-row');
      const textX=el=>{let range=document.createRange();range.selectNodeContents(el);return range.getBoundingClientRect().left};
      return {title:textX(note.querySelector('.note-title')),body:textX(note.querySelector('.note-content')),
        noteGap:textX(note.querySelector('.note-title'))-note.querySelector('.drag').getBoundingClientRect().left,
        rowGap:textX(row.querySelector('.num'))-row.querySelector('.drag').getBoundingClientRect().left};
    }''')
    assert abs(geometry['title']-geometry['body']) < 1, geometry
    assert abs(geometry['noteGap']-geometry['rowGap']) < 1, geometry
    page.screenshot(path='/tmp/xishu-note-layout-desktop.png', full_page=True)
    print('Handle alignment, tall-note spacing, title/body alignment and matching equation spacing passed')

    def export_png():
        page.locator('[data-action="share"]').click()
        with page.expect_download() as download:
            page.locator('[data-action="export-image"]').click()
        data = open(download.value.path(), 'rb').read()
        assert data[:8] == b'\x89PNG\r\n\x1a\n'
        return data, struct.unpack('>II', data[16:24])

    # A note-only canvas must export, including content far outside the viewport.
    page.locator('[data-action="new-canvas"]').click()
    place(60, 70).fill('说明文本框\n预算含运费，确认后采购。')
    page.locator('[data-note-finish]').click()
    data, size = export_png()
    assert 300 <= size[0] <= 330 and 110 <= size[1] <= 180, size
    encoded = base64.b64encode(data).decode()
    ink = page.evaluate('''async data=>{let i=new Image();i.src='data:image/png;base64,'+data;await i.decode();let c=document.createElement('canvas');c.width=i.width;c.height=i.height;let x=c.getContext('2d');x.drawImage(i,0,0);let d=x.getImageData(20,60,270,50).data,n=0;for(let k=0;k<d.length;k+=4)if(d[k]<150&&d[k+1]<170&&d[k+2]<200)n++;return n}''', encoded)
    assert ink > 100, 'export must include the text, not only the box background'
    open('/tmp/xishu-note-only.png','wb').write(data)
    page.locator('[data-action="settings"]').click()
    page.locator('#dark').check()
    page.locator('[data-action="close"]').click()
    dark_data, dark_size = export_png()
    assert dark_size == size
    page.evaluate('''async key=>{let w=await readSaved(),s=w.canvases.find(c=>c.id===w.activeId).state;s.notes[0].x=22000;s.notes[0].y=18000;await seed(key,JSON.stringify(w))}''', KEY)
    page.reload()
    page.evaluate("let c=document.querySelector('#canvas');c.scrollLeft=22000;c.scrollTop=18000")
    _, far_size = export_png()
    assert far_size == size, 'far notes must be cropped to their content'
    page.emulate_media(media='print')
    assert page.locator('.text-note button').count() == 0
    assert page.locator('.note-drag').evaluate("e=>getComputedStyle(e).visibility") == 'hidden'
    assert page.locator('.note-content').is_visible()
    page.emulate_media(media='screen')
    # User text must keep wrapping on narrow screens without persistent controls.
    page.set_viewport_size({'width':390,'height':844})
    page.locator('[data-action="new-canvas"]').click()
    place(20, 35).fill('手机说明\n'+'连续长文本'*30)
    page.locator('[data-note-finish]').click()
    assert page.locator('.note-content').evaluate('e=>e.scrollWidth<=e.clientWidth')
    assert page.locator('.text-note').bounding_box()['width'] <= 342
    page.screenshot(path='/tmp/xishu-note-mobile.png', full_page=True)
    print('Note-only PNG, far-content cropping, dark mode, print and mobile wrapping passed:', size)
    assert not errors, errors
    browser.close()
