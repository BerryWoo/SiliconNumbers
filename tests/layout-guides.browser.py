from browser import CHROME, URL
import base64
import json
import struct
from playwright.sync_api import sync_playwright


KEY = 'youshu-workspaces-v2'

def row(id, x, y):
    return {'id':id,'resultId':id+'result','resultLabel':'合计','resultLinked':False,
            'tokens':[{'id':id+'num','type':'num','value':'12','label':'单价'},
                      {'id':id+'op','type':'op','value':'×'},
                      {'id':id+'qty','type':'num','value':'3','label':'数量'}], 'x':x,'y':y}

state = {'rows':[row('left1',110,60),row('left2',200,200),row('middle1',530,80),
                 row('middle2',650,260),row('right1',970,170),row('middle3',700,650)],
         'graphs':[], 'notes':[{'id':'leftnote','title':'左栏说明','text':'在本栏排列','x':140,'y':450},
                               {'id':'midnote','title':'中栏说明','text':'长说明内容\n'*6,'x':620,'y':460}],
         'settings':{'angle':'rad','decimals':6,'dark':False},'selected':None,'activeRow':None}

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME,
                                headless=True,args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1720,'height':1100},accept_downloads=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/settings',lambda route:route.fulfill(status=200,content_type='application/json',body='{"configured":true,"model":"test"}'))
    page.goto(URL)
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify(x))',
                  {'activeId':'c1','canvases':[{'id':'c1','name':'分栏排版','state':state}]})
    page.reload()
    toggle = page.locator('.sheet-head [data-action="guides"]')
    def saved():
        return page.evaluate('''async key=>{let w=await readSaved();return w.canvases.find(c=>c.id===w.activeId).state}''',KEY)
    def undo(): page.keyboard.press('Control+z')
    def redo(): page.keyboard.press('Control+Shift+z')
    def item(kind,id): return next(x for x in saved()[kind] if x['id']==id)

    assert toggle.evaluate('e=>e.previousElementSibling.dataset.action') == 'ai-open'
    assert saved()['guides'] == [], 'legacy canvases start without guides'
    toggle.click()
    assert toggle.inner_text() == '完成参考线编辑'
    assert page.locator('#guide-edit-hint').is_visible()
    page.locator('#canvas').click(position={'x':400,'y':400})
    page.locator('#canvas').click(position={'x':800,'y':400})
    assert [g['x'] for g in saved()['guides']] == [400,800]
    assert len(saved()['rows']) == len(state['rows']) and page.locator('.expression-input').count() == 0
    undo(); assert len(saved()['guides']) == 1 and toggle.get_attribute('aria-pressed') == 'true'
    redo(); assert len(saved()['guides']) == 2
    page.locator('#canvas').click(position={'x':410,'y':400})
    assert len(saved()['guides']) == 2
    guide_id = saved()['guides'][0]['id']
    grip = page.locator(f'[data-guide-id="{guide_id}"] .guide-grip')
    box = grip.bounding_box()
    page.mouse.move(box['x']+20,box['y']+12);page.mouse.down()
    page.mouse.move(box['x']+90,box['y']+12,steps=10);page.mouse.up()
    assert item('guides',guide_id)['x'] == 470
    undo(); assert item('guides',guide_id)['x'] == 400
    redo(); assert item('guides',guide_id)['x'] == 470
    undo()
    # Cancelling an in-progress drag preserves both positions and redo history.
    grip = page.locator(f'[data-guide-id="{guide_id}"] .guide-grip');box=grip.bounding_box()
    page.mouse.move(box['x']+20,box['y']+12);page.mouse.down()
    page.mouse.move(box['x']+60,box['y']+12,steps=8)
    page.keyboard.press('Escape');page.mouse.up()
    assert item('guides',guide_id)['x'] == 400 and page.locator('#layout-guides').is_hidden()
    redo();assert item('guides',guide_id)['x'] == 470
    undo()
    toggle.click()
    page.locator(f'[data-guide-delete="{guide_id}"]').click()
    assert len(saved()['guides']) == 1
    undo();assert len(saved()['guides']) == 2
    page.screenshot(path='/tmp/xishu-guides-edit.png',full_page=True)
    toggle.click()
    assert page.locator('#layout-guides').is_hidden() and page.locator('.layout-guide').count() == 0
    print('Placement, editing visibility, dragging/cancel, deletion and undo/redo passed')

    def align_row(id): page.locator(f'.drag[data-move-row="{id}"]').dblclick()
    align_row('left1');align_row('middle1');align_row('middle2');align_row('right1')
    assert (item('rows','left1')['x'],item('rows','left1')['y']) == (30,30)
    assert (item('rows','middle1')['x'],item('rows','middle1')['y']) == (430,30)
    assert (item('rows','middle2')['x'],item('rows','middle2')['y']) == (430,135), 'ignore a closer row in another column'
    assert (item('rows','right1')['x'],item('rows','right1')['y']) == (830,30)
    align_row('left2')
    page.locator('[data-move-note="leftnote"]').dblclick()
    page.locator('[data-move-note="midnote"]').dblclick()
    assert (item('notes','leftnote')['x'],item('notes','leftnote')['y']) == (30,240)
    assert (item('notes','midnote')['x'],item('notes','midnote')['y']) == (430,240)
    align_row('middle3')
    note_box=page.locator('[data-note="midnote"]').bounding_box()
    row_box=page.locator('[data-row="middle3"]').bounding_box()
    assert item('rows','middle3')['x'] == 430
    assert 29 <= row_box['y']-note_box['y']-note_box['height'] <= 31
    undo();assert item('rows','middle3')['x'] == 700
    redo();assert item('rows','middle3')['x'] == 430
    page.screenshot(path='/tmp/xishu-guides-hidden.png',full_page=True)
    page.reload()
    assert len(saved()['guides']) == 2 and page.locator('#layout-guides').is_hidden()
    page.locator('[data-action="new-canvas"]').click()
    assert saved()['guides'] == []
    page.locator('[data-canvas="c1"]').click()
    assert len(saved()['guides']) == 2
    print('Independent column layout, notes, tall-content spacing and canvas persistence passed')

    def export_png():
        page.locator('[data-action="share"]').click()
        with page.expect_download() as download: page.locator('[data-action="export-image"]').click()
        return open(download.value.path(),'rb').read()
    without_guides=export_png()
    toggle.click()
    with_guides=export_png()
    open('/tmp/xishu-guides-export-hidden.png','wb').write(without_guides)
    open('/tmp/xishu-guides-export-editing.png','wb').write(with_guides)
    assert struct.unpack('>II',with_guides[16:24]) == struct.unpack('>II',without_guides[16:24])
    # Both guide columns are blank between content. Inspect their pixels instead
    # of comparing PNG bytes: html2canvas shadows vary with the page's origin.
    guide_pixels=page.evaluate('''async data=>{let i=new Image();i.src='data:image/png;base64,'+data;await i.decode();let c=document.createElement('canvas');c.width=i.width;c.height=i.height;let x=c.getContext('2d');x.drawImage(i,0,0);let d=x.getImageData(0,0,c.width,c.height).data,n=0;for(let col of [390,790])for(let y=0;y<c.height;y++)for(let dx=-3;dx<=3;dx++){let k=(y*c.width+col+dx)*4;if(d[k]!==255||d[k+1]!==255||d[k+2]!==255)n++}return n}''',base64.b64encode(with_guides).decode())
    assert guide_pixels == 0, 'visible editing guides must not appear in the PNG'
    assert toggle.get_attribute('aria-pressed') == 'true'
    page.emulate_media(media='print')
    assert page.locator('#layout-guides').is_hidden() and page.locator('#guide-edit-hint').is_hidden()
    page.emulate_media(media='screen')
    assert page.locator('#layout-guides').is_visible()
    page.locator('[data-action="labels"]').click()
    assert toggle.get_attribute('aria-pressed') == 'false'
    toggle.click()
    assert page.locator('[data-action="labels"]').get_attribute('aria-pressed') == 'false'
    page.locator('[data-action="settings"]').click()
    page.locator('#dark').check();page.locator('[data-action="close"]').click()
    page.screenshot(path='/tmp/xishu-guides-dark.png',full_page=True)
    print('PNG excludes guides, print hides guides, edit modes and dark theme passed')

    # Backup roundtrip, clear with undo, validation and older backups.
    page.locator('[data-action="settings"]').click()
    with page.expect_download() as download: page.locator('[data-action="export-workspace"]').click()
    backup=json.loads(open(download.value.path()).read())
    page.locator('[data-action="clear-all"]').click();page.locator('[data-action="confirm-clear"]').click()
    assert saved()['guides'] == []
    undo();assert len(saved()['guides']) == 2
    def import_backup(data,valid=True):
        page.locator('[data-action="settings"]').click()
        if valid: page.once('dialog',lambda dialog:dialog.accept())
        page.locator('#workspace-file').set_input_files({'name':'guides.json','mimeType':'application/json','buffer':json.dumps(data).encode()})
        if valid: page.wait_for_function("document.querySelector('#toast').textContent==='画布备份已导入'")
        else:
            page.wait_for_function("document.querySelector('#toast').textContent.includes('参考线数据不正确')")
            page.locator('[data-action="close"]').click()
    import_backup(backup);assert len(saved()['guides']) == 2
    for malformed in ([{'id':'bad','x':'400'}],[{'id':'bad','x':-1}],[{'id':'same','x':300},{'id':'same','x':400}]):
        invalid=json.loads(json.dumps(backup));invalid['workspace']['canvases'][0]['state']['guides']=malformed
        import_backup(invalid,False);assert len(saved()['guides']) == 2
    legacy=json.loads(json.dumps(backup))
    for c in legacy['workspace']['canvases']: c['state'].pop('guides',None)
    import_backup(legacy);assert saved()['guides'] == []
    print('Backup roundtrip, clear/undo, invalid guide rejection and legacy import passed')

    # Scrolled placement uses canvas coordinates, then hidden guides remain inert.
    toggle.click()
    page.locator('#canvas').evaluate('c=>{c.scrollLeft=300;c.scrollTop=160}')
    offset=page.locator('#canvas').evaluate('c=>({x:c.scrollLeft,y:c.scrollTop})')
    page.locator('#canvas').click(position={'x':900,'y':400})
    assert saved()['guides'][0]['x'] == offset['x']+900
    page.keyboard.press('Escape')
    page.locator('#canvas').click(position={'x':900,'y':400})
    assert page.locator('.expression-input').count() == 1
    page.locator('.expression-input').press('Escape')
    mobile=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    mobile.on('pageerror',lambda e:errors.append(str(e)))
    mobile.goto(URL);mobile.locator('[data-action="new-canvas"]').tap()
    mobile.locator('[data-action="guides"]').tap()
    mobile.locator('#canvas').tap(position={'x':160,'y':150})
    assert mobile.locator('.layout-guide').count() == 1
    mobile.screenshot(path='/tmp/xishu-guides-mobile.png',full_page=True)
    mobile.locator('[data-guide-delete]').tap();assert mobile.locator('.layout-guide').count() == 0
    mobile.locator('[data-action="guides"]').tap();assert mobile.locator('#layout-guides').is_hidden()
    print('Scrolled placement, hidden-guide click-through and mobile touch editing passed')
    assert not errors, errors
    browser.close()
