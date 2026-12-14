from browser import CHROME, URL
from playwright.sync_api import sync_playwright
import json

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox'])
    page = browser.new_page()
    responses = []
    def route(request):
        body = request.request.post_data_json
        assert body['canvas']['rows'][0]['tokens'][0]['label'] == '显卡'
        route_data = responses.pop(0)
        request.fulfill(status=200, content_type='application/json', body=json.dumps(route_data))
    page.route('**/api/parse', route)
    page.goto(URL)
    state = {'rows': [{'id':'r1','resultId':'z1','resultLabel':'合计','resultLinked':True,'x':30,'y':30,'tokens':[{'id':'n1','type':'num','value':'3000','label':'显卡'},{'id':'o1','type':'op','value':'+'},{'id':'n2','type':'num','value':'500','label':'内存'}]}, {'id':'r2','resultId':'z2','resultLabel':'含税','resultLinked':False,'x':30,'y':135,'tokens':[{'id':'ref','type':'ref','source':'z1','label':'合计'},{'id':'o2','type':'op','value':'×'},{'id':'n3','type':'num','value':'1.05','label':'含税系数'}]}], 'graphs':[{'id':'g1','rowId':'r1','tokenId':'n1','min':0,'max':100,'ymin':0,'ymax':100,'x':350,'y':315}], 'settings':{'angle':'rad','decimals':6,'dark':False}, 'activeRow':None,'selected':None}
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify({activeId:"c1",canvases:[{id:"c1",name:"测试",state:x}]}))', state)
    page.reload(); page.locator('[data-action="ai-open"]').click()
    def send(data, attempts=1):
        responses.extend([data] * attempts)
        count=page.locator('.ai-assistant:not(.ai-thinking)').count()
        page.locator('#ai-text').fill('修改测试');page.locator('#ai-send').click()
        page.wait_for_function('(n)=>document.querySelectorAll(".ai-assistant:not(.ai-thinking)").length>n',arg=count)
        assert not responses
        return page.locator('.ai-assistant:not(.ai-thinking)').last
    edit={'status':'edit','changes':[{'type':'set','id':'n1','value':'2800'}]}
    reply=send(edit);assert '3000 → 2800' in reply.inner_text();assert page.locator('[data-token="n1"]').inner_text()=='3000'
    reply.locator('[data-action="ai-apply"]').click();assert page.locator('[data-token="z2"]').inner_text()=='3465'
    page.keyboard.press('Control+z');assert page.locator('[data-token="z2"]').inner_text()=='3675'
    reply=send(edit);page.locator('[data-token="n2"]').dblclick();page.locator('.inline-number').fill('600');page.locator('.inline-number').press('Enter');reply.locator('[data-action="ai-apply"]').click();assert page.locator('[data-token="n1"]').inner_text()=='3000';assert '画布内容已变化' in page.locator('#toast').inner_text()
    bad=send({'status':'edit','changes':[{'type':'set','id':'z1','value':'0'}]}, 3);assert bad.locator('[data-action="ai-apply"]').count()==0;assert page.locator('[data-token="n1"]').inner_text()=='3000'
    mixed={'status':'edit','changes':[{'type':'append','row_id':'r1','op':'+','value':'12','label':'咖啡'},{'type':'add_row','id':'year','label':'年结余','tokens':[{'type':'canvas_ref','source':'z2'},{'type':'op','value':'×'},{'type':'num','value':'12','label':'月数'}]}]}
    reply=send(mixed);assert '咖啡' in reply.inner_text() and '45511.2' in reply.inner_text();assert page.locator('.calc-row').count()==2
    reply.locator('[data-action="ai-apply"]').click();assert page.locator('.calc-row').count()==3;assert page.locator('.calc-row').nth(2).locator('.result').inner_text()=='45511.2'
    page.locator('[data-token="n1"]').dblclick();page.locator('.inline-number').fill('2000');page.locator('.inline-number').press('Enter');assert page.locator('.calc-row').nth(2).locator('.result').inner_text()=='32911.2'
    page.keyboard.press('Control+z');assert page.locator('.calc-row').nth(2).locator('.result').inner_text()=='45511.2';page.keyboard.press('Control+z');assert page.locator('.calc-row').count()==2 and page.locator('[data-token="z1"]').inner_text()=='3600'
    badmixed={'status':'edit','changes':[{'type':'append','row_id':'r1','op':'+','value':'12','label':'咖啡'},{'type':'add_row','id':'year','label':'年结余','tokens':[{'type':'canvas_ref','source':'missing'}]}]}
    reply=send(badmixed, 3);assert reply.locator('[data-action="ai-apply"]').count()==0;assert page.locator('[data-token="z1"]').inner_text()=='3600'
    page.evaluate("Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText: async value => {window.copiedText=value}}})")
    answer=send({'status':'answer','text':'配置清单：\n显卡 3000 元\n内存 600 元\n合计 3600 元 <script>alert(1)</script>'});assert answer.locator('[data-action="ai-copy"]').count()==1 and answer.locator('script').count()==0
    answer.locator('[data-action="ai-copy"]').click();assert page.evaluate('window.copiedText').startswith('配置清单：\n显卡 3000')
    page.evaluate("Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText: async () => {throw Error('denied')}}}); document.execCommand = cmd => {window.fallbackCopied = document.activeElement.value; return cmd === 'copy'}")
    answer.locator('[data-action="ai-copy"]').click();assert page.evaluate('window.fallbackCopied').startswith('配置清单：\n显卡 3000')
    rename=send({'status':'edit','changes':[{'type':'rename_canvas','name':'新配置'}]});assert '测试 → 新配置' in rename.inner_text();assert page.locator('#canvas-title').inner_text()=='测试';rename.locator('[data-action="ai-apply"]').click();assert page.locator('#canvas-title').inner_text()=='新配置'
    page.keyboard.press('Control+z');assert page.locator('#canvas-title').inner_text()=='测试';page.keyboard.press('Control+Shift+z');assert page.locator('#canvas-title').inner_text()=='新配置';page.reload();assert page.locator('#canvas-title').inner_text()=='新配置';page.locator('[data-action="ai-open"]').click()
    rename=send({'status':'edit','changes':[{'type':'rename_canvas','name':'应该拦截'}]});page.locator('[data-action="rename-canvas"]').click();page.locator('#canvas-rename-input').fill('手动改名');page.locator('[data-action="confirm-rename-canvas"]').click();rename.locator('[data-action="ai-apply"]').click();assert page.locator('#canvas-title').inner_text()=='手动改名';assert '画布内容已变化' in page.locator('#toast').inner_text()
    invalid=send({'status':'edit','changes':[{'type':'rename_canvas','name':' '*3}]}, 3);assert invalid.locator('[data-action="ai-apply"]').count()==0;assert page.locator('#canvas-title').inner_text()=='手动改名'
    combined=send({'status':'edit','changes':[{'type':'rename_canvas','name':'组合测试'},{'type':'set','id':'n1','value':'2800'}]});combined.locator('[data-action="ai-apply"]').click();assert page.locator('#canvas-title').inner_text()=='组合测试' and page.locator('[data-token="n1"]').inner_text()=='2800'
    page.keyboard.press('Control+z');assert page.locator('#canvas-title').inner_text()=='手动改名' and page.locator('[data-token="n1"]').inner_text()=='3000';page.keyboard.press('Control+Shift+z');assert page.locator('#canvas-title').inner_text()=='组合测试' and page.locator('[data-token="n1"]').inner_text()=='2800'
    replacement={'status':'replace','note':'重新整理','rows':[{'id':'new1','label':'小计','tokens':[{'type':'num','value':'100','label':'收入'},{'type':'op','value':'+'},{'type':'num','value':'20','label':'奖金'}]},{'id':'new2','label':'年收入','tokens':[{'type':'ref','source':'new1'},{'type':'op','value':'×'},{'type':'num','value':'12','label':'月数'}]}]}
    reply=send(replacement);assert reply.locator('[data-action="ai-insert"]').count()==0 and '2 条算式和 1 个图表' in reply.inner_text();assert page.locator('.calc-row').count()==2
    reply.locator('[data-action="ai-replace"]').click();assert page.locator('.calc-row').count()==2 and page.locator('.graph-card').count()==0;assert page.locator('.calc-row').nth(1).locator('.result').inner_text()=='1440';assert page.locator('[data-token="n1"]').count()==0
    page.locator('.calc-row').nth(0).locator('.num').first.dblclick();page.locator('.inline-number').fill('200');page.locator('.inline-number').press('Enter');assert page.locator('.calc-row').nth(1).locator('.result').inner_text()=='2640';page.keyboard.press('Control+z');page.keyboard.press('Control+z');assert page.locator('[data-token="n1"]').inner_text()=='2800' and page.locator('.graph-card').count()==1
    stale=send(replacement);page.locator('[data-token="n2"]').dblclick();page.locator('.inline-number').fill('700');page.locator('.inline-number').press('Enter');stale.locator('[data-action="ai-replace"]').click();assert page.locator('[data-token="n2"]').inner_text()=='700' and '画布内容已变化' in page.locator('#toast').inner_text()
    invalid=send({'status':'replace','rows':[{'id':'x','label':'错误','tokens':[{'type':'ref','source':'missing'}]}]}, 3);assert invalid.locator('[data-action="ai-replace"]').count()==0 and page.locator('[data-token="n2"]').inner_text()=='700'
    fallback={'status':'ready','rows':[{'id':'one','label':'新算式','tokens':[{'type':'num','value':'42','label':'金额'}]}]}
    reply=send(fallback);assert reply.locator('[data-action="ai-insert"]').count()==1 and reply.locator('[data-action="ai-replace"]').count()==1;assert '2 条算式和 1 个图表' in reply.inner_text()
    reply.locator('[data-action="ai-insert"]').click();assert page.locator('.calc-row').count()==3 and page.locator('.graph-card').count()==1;page.keyboard.press('Control+z');assert page.locator('.calc-row').count()==2
    reply.locator('[data-action="ai-replace"]').click();assert page.locator('.calc-row').count()==1 and page.locator('.graph-card').count()==0;page.keyboard.press('Control+z');assert page.locator('.calc-row').count()==2 and page.locator('.graph-card').count()==1
    move=send({'status':'edit','changes':[{'type':'move_row','row_id':'r2','placement':'top'}]});assert '最上方' in move.inner_text();assert page.locator('[data-row="r1"]').bounding_box()['y'] < page.locator('[data-row="r2"]').bounding_box()['y']
    move.locator('[data-action="ai-apply"]').click();assert page.locator('[data-row="r2"]').bounding_box()['y'] < page.locator('[data-row="r1"]').bounding_box()['y'];assert page.locator('[data-token="z2"]').inner_text()=='3675' and page.locator('.graph-card').count()==1
    page.keyboard.press('Control+z');assert page.locator('[data-row="r1"]').bounding_box()['y'] < page.locator('[data-row="r2"]').bounding_box()['y']
    invalid_move=send({'status':'edit','changes':[{'type':'move_row','row_id':'r2','placement':'before','target_row_id':'missing'}]}, 3);assert invalid_move.locator('[data-action="ai-apply"]').count()==0
    forward={'status':'replace','rows':[{'id':'later-result','label':'最终','tokens':[{'type':'ref','source':'base'},{'type':'op','value':'×'},{'type':'num','value':'2','label':'倍数'}]},{'id':'base','label':'来源','tokens':[{'type':'num','value':'42','label':'本金'}]}]}
    reply=send(forward);assert '84' in reply.inner_text();reply.locator('[data-action="ai-replace"]').click();assert page.locator('.calc-row').first.locator('.result').inner_text()=='84';page.locator('.calc-row').nth(1).locator('.num').dblclick();page.locator('.inline-number').fill('50');page.locator('.inline-number').press('Enter');assert page.locator('.calc-row').first.locator('.result').inner_text()=='100';page.keyboard.press('Control+z');page.keyboard.press('Control+z')
    cycle={'status':'replace','rows':[{'id':'a','label':'甲','tokens':[{'type':'ref','source':'b'}]},{'id':'b','label':'乙','tokens':[{'type':'ref','source':'a'}]}]};reply=send(cycle, 3);assert reply.locator('[data-action="ai-replace"]').count()==0 and '循环引用' in reply.inner_text()
    print('AI move, preserved graph and references, forward references, cycle prevention and undo passed')
    browser.close()
