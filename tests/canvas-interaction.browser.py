from browser import CHROME, URL
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=CHROME,headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(URL);page.locator('[data-action="new-canvas"]').click()
    def draft(x,y,text):
        page.locator('#canvas').click(position={'x':x,'y':y});field=page.locator('.expression-input');field.fill(text);field.press('Enter')
    def drag_between(source,target,x_fraction):
        a=source.bounding_box();b=target.bounding_box();page.mouse.move(a['x']+a['width']/2,a['y']+a['height']/2);page.mouse.down();page.mouse.move(b['x']+b['width']*x_fraction,b['y']+b['height']/2,steps=12);page.mouse.up();page.wait_for_timeout(30)
    draft(150,90,'41600');draft(150,230,'316-')
    assert page.locator('.calc-row').count()==2
    first=page.locator('.calc-row').nth(0);second=page.locator('.calc-row').nth(1)
    assert second.locator('.op').inner_text()=='-' and second.locator('.result').inner_text()=='错误'
    drag_between(first.locator('.result'),second.locator('.op'),.85)
    assert second.locator('.ref').count()==1 and second.locator('.result').inner_text()=='-41284'
    first.locator('.num').dblclick();page.locator('.inline-number').fill('40000');page.locator('.inline-number').press('Enter');assert second.locator('.result').inner_text()=='-39684'
    page.keyboard.press('Control+z');page.keyboard.press('Control+z');assert second.locator('.result').inner_text()=='错误'
    state={'rows':[{'id':'r1','resultId':'z1','resultLabel':'合计','resultLinked':True,'x':30,'y':30,'tokens':[{'id':'n1','type':'num','value':'39280','label':'来源'}]},{'id':'r2','resultId':'z2','resultLabel':'差额','resultLinked':False,'x':30,'y':180,'tokens':[{'id':'ref1','type':'ref','source':'z1','label':''},{'id':'n2','type':'num','value':'41600','label':'报价'},{'id':'minus','type':'op','value':'-'}]}],'graphs':[],'settings':{'angle':'rad','decimals':6,'dark':False},'activeRow':None,'selected':None}
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify({activeId:"c1",canvases:[{id:"c1",name:"测试",state:x}]}))',state);page.reload()
    source=page.locator('[data-token="minus"]');target=page.locator('[data-token="n2"]');before=page.locator('[data-row="r2"]').bounding_box();drag_between(source,target,.15)
    order=page.locator('[data-row="r2"] [data-token]').evaluate_all('(els)=>els.map(e=>e.dataset.token)');assert order==['ref1','minus','n2','z2'];assert page.locator('[data-token="z2"]').inner_text()=='-2320';assert abs(page.locator('[data-row="r2"]').bounding_box()['x']-before['x'])<1
    page.keyboard.press('Control+z');assert page.locator('[data-token="z2"]').inner_text()=='错误';page.keyboard.press('Control+Shift+z');assert page.locator('[data-token="z2"]').inner_text()=='-2320'
    label=page.locator('[data-token="ref1"]').locator('..').locator('.token-label');assert label.inner_text()=='合计';label.dblclick();editor=page.locator('.token-label.label-input');assert editor.count()==1;editor.fill('项目合计');editor.evaluate("e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,isComposing:true}))");assert editor.count()==1;editor.press('Enter');assert page.locator('[data-token="z1"]').locator('..').locator('.token-label').inner_text()=='项目合计';assert page.locator('[data-token="ref1"]').locator('..').locator('.token-label').inner_text()=='项目合计'
    page.keyboard.press('Control+z');assert page.locator('[data-token="ref1"]').locator('..').locator('.token-label').inner_text()=='合计'
    label=page.locator('[data-token="n2"]').locator('..').locator('.token-label');label.dblclick();page.locator('.token-label.label-input').fill('取消修改');page.locator('.token-label.label-input').press('Escape');assert page.locator('[data-token="n2"]').locator('..').locator('.token-label').inner_text()=='报价'
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify({activeId:"c1",canvases:[{id:"c1",name:"测试",state:x}]}))',state);page.reload()
    drag_between(page.locator('[data-token="minus"]'),page.locator('[data-token="n1"]'),.15);assert page.locator('[data-row="r1"] [data-token]').evaluate_all('(els)=>els.map(e=>e.dataset.token)')==['minus','n1','z1'];assert page.locator('[data-token="z1"]').inner_text()=='-39280';page.keyboard.press('Control+z');assert page.locator('[data-token="z1"]').inner_text()=='39280'
    source=page.locator('[data-token="minus"]').bounding_box();canvas=page.locator('#canvas').bounding_box();page.mouse.move(source['x']+source['width']/2,source['y']+source['height']/2);page.mouse.down();page.mouse.move(canvas['x']+700,canvas['y']+450,steps=12);page.mouse.up();page.wait_for_timeout(30);assert page.locator('.calc-row').count()==3;assert page.locator('.calc-row').last.locator('.op').inner_text()=='-' and page.locator('.calc-row').last.locator('.result').inner_text()=='错误';page.keyboard.press('Control+z');assert page.locator('.calc-row').count()==2 and page.locator('[data-token="minus"]').count()==1
    assert not errors;print('Incomplete expression, linked-result drag, operator moves within/across rows and to canvas, label double-click, IME and undo passed');browser.close()
