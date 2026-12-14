"""Release gates for storage, calculations and client-side AI. No external service."""
import json
from playwright.sync_api import sync_playwright,expect
from browser import CHROME, URL, ROOT, FIXTURE, offline

def new(ctx):
    p=ctx.new_page()
    p.set_default_timeout(6000)
    p.add_init_script(FIXTURE)
    p.route("**/*",lambda r:offline(r,ROOT/'dist/web'))
    p.goto(URL)
    return p

def act(p, name):
    p.locator(f'[data-action="{name}"]:visible').first.click()

def draft(p, text, y=90):
    p.locator('#canvas').click(position={'x':105,'y':y})
    field=p.locator('.expression-input')
    field.fill(text)
    field.press('Enter')
    if field.count():
        field.press('Escape')
        return None
    return p.locator('.result').last.inner_text()

def flush(p):
    return p.evaluate("async()=>await (await xishuReady).flush()")

def saved(p):
    return p.evaluate("readSaved()")

def backup(p):
    with p.expect_download() as event:
        act(p,'export-workspace')
    return json.loads(event.value.path().read_text())

def rename(p,name):
    act(p,'rename-canvas')
    p.locator('#canvas-rename-input').fill(name)
    act(p,'confirm-rename-canvas')

def load_file(p, obj, accept=True):
    with p.expect_event('dialog') as event:
        p.locator('#workspace-file').set_input_files({'name':'backup.json','mimeType':'application/json','buffer':json.dumps(obj).encode()})
    if accept: event.value.accept()
    else: event.value.dismiss()

def storage(b):
    with b.new_context(viewport={"width":1440,"height":1000}) as ctx:
        a,c=new(ctx),new(ctx)
        act(a,'new-canvas')
        assert draft(a,'101+1')=='102'
        assert flush(a)
        c.locator('.token.num').first.click()
        a.reload()
        assert len(saved(a)['canvases'])==2
        expect(a.locator('.result')).to_have_text('102')
        rev=lambda p:p.evaluate("""async()=>{const store=XishuStore.create(()=>{},()=>true);await store.load(()=>null);return store.revision()}""")
        old=rev(a)
        a.locator('.token.num').first.click()
        a.keyboard.press('Escape')
        a.locator('#canvas').click(position={'x':120,'y':240})
        a.keyboard.press('Escape')
        flush(a)
        assert rev(a)==old,'view-only writes'
        # Force disjoint edits against one base, then competing edits on the same id.
        result=a.evaluate("""async()=>{
          const create=()=>XishuStore.create(()=>{},()=>true)
          const A=create(),B=create(),C=create()
          const [{workspace:w}]=await Promise.all([A,B,C].map(s=>s.load(()=>null)))
          const write=(s,i,name)=>s.write({writes:[{...w.canvases[i],name}],activeId:w.activeId,deletes:[]})
          return Promise.all([write(A,0,'左'),write(B,1,'右'),write(C,0,'冲突')])
        }""")
        assert result==[True,True,False],result
        assert [x['name'] for x in saved(a)['canvases']]==['左','右']
    with b.new_context(viewport={"width":1440,"height":1000}) as ctx:
        a,c=new(ctx),new(ctx)
        c.locator('.token.num').first.dblclick()
        c.locator('.inline-number').fill('999')
        rename(a,'另一页')
        flush(a)
        expect(c.locator('#storage-notice')).to_contain_text('版本冲突')
        c.locator('.inline-number').press('Enter')
        with c.expect_download() as ev:c.locator('#emergency-export').click()
        copy=json.loads(ev.value.path().read_text())
        assert copy['workspace']['canvases'][0]['state']['rows'][0]['tokens'][0]['value']=='999'
        assert saved(a)['canvases'][0]['name']=='另一页'
    print('T01 · tabs, disjoint writes, same-revision conflict, rescue and zero view writes passed')

def recover(b):
    with b.new_context(viewport={"width":1440,"height":1000}) as ctx:
        p=new(ctx)
        p.evaluate("""()=>{
          const put=IDBObjectStore.prototype.put
          IDBObjectStore.prototype.put=function(...args){
            if(this.name==='canvases')throw new DOMException('quota','QuotaExceededError')
            return put.apply(this,args)
          }
        }""")
        rename(p,'待救援')
        expect(p.locator('#storage-notice')).to_contain_text('未保存')
        with p.expect_download() as event:p.locator('#emergency-export').click()
        rescued=json.loads(event.value.path().read_text())
        assert rescued['workspace']['canvases'][0]['name']=='待救援'
        assert saved(p)['canvases'][0]['name']=='画布 1'
    with b.new_context(viewport={"width":1440,"height":1000}) as ctx:
        ctx.add_init_script("localStorage.setItem('youshu-workspaces-v2','{invalid')")
        p=new(ctx)
        expect(p.locator('#storage-notice')).to_be_visible()
        assert p.evaluate("localStorage.getItem('youshu-workspaces-v2')")=='{invalid'
        p.locator('#rescue-import').click()
        load_file(p,rescued)
        expect(p.locator('#canvas-title')).to_have_text('待救援')
        p.reload()
        expect(p.locator('#canvas-title')).to_have_text('待救援')
    with b.new_context(viewport={"width":1440,"height":1000}) as ctx:
        state=rescued['workspace']['canvases'][0]['state']
        ctx.add_init_script("localStorage.setItem('youshu-state-v1',JSON.stringify("+json.dumps(state)+"))")
        p=new(ctx)
        assert len(saved(p)['canvases'][0]['state']['rows'])==4
        act(p,'settings')
        p.locator('#decimals').fill('2.5')
        p.locator('#decimals').press('Tab')
        obj=backup(p)
        assert obj['workspace']['canvases'][0]['state']['settings']['decimals']==6
        load_file(p,rescued,False)
        expect(p.locator('#canvas-title')).to_have_text('画布 1')
        load_file(p,rescued)
        expect(p.locator('#canvas-title')).to_have_text('待救援')
        act(p,'settings')
        p.once('dialog',lambda d:d.accept())
        act(p,'restore-previous')
        expect(p.locator('#canvas-title')).to_have_text('画布 1')
        assert len(saved(p)['canvases'][0]['state']['rows'])==4
    print('T02–03 · quota fault, invalid storage, recovery, v1 migration, decimal limits and restore passed')

def calc(b):
    with b.new_context(viewport={"width":1440,"height":1000}) as ctx:
        p=new(ctx)
        field=p.locator('.inline-number')
        p.locator('.token.num').first.dblclick()
        field.press('Control+a');field.press_sequentially('10+x');field.press('Tab')
        expect(p.locator('.token.num').first).to_have_text('96')
        expect(p.locator('.result').first).to_have_text('115.2')
        p.locator('.token.num').first.click(button='right')
        act(p,'slider');p.locator('#edit-number').fill('');act(p,'close')
        p.reload()
        expect(p.locator('.token.num').first).to_have_text('96')
        act(p,'new-canvas')
        for text in ['1/(1/0)','sqrt(-1)^0','()^0','171!','7/0','1e9999','(2+4']:
            assert draft(p,text) is None,text
        for i,(expr,value) in enumerate([('1000000000000+1','1000000000001'),('96+20%','115.2'),('-2^2','4'),('2^3^2','512'),('4!','24')]):
            assert draft(p,expr,70+85*i)==value,expr
        p.keyboard.press('Control+z')
        p.locator('.token.num').first.dblclick()
        field.fill('17');field.press('Escape')
        p.keyboard.press('Control+Shift+z')
        expect(p.locator('.result').last).to_have_text('24')
        p.evaluate("Object.defineProperty(navigator,'clipboard',{value:undefined});document.execCommand=()=>false")
        act(p,'share');act(p,'copy-all')
        assert '1000000000001' in p.locator('#copy-field').input_value()
    print('T04–06 · draft rollback, undo, precision, invalid operations, precedence and clipboard passed')


def ai(b):
    with b.new_context(viewport={'width':1440,'height':900}) as ctx:
        p=new(ctx)
        act(p,'new-canvas')
        assert draft(p,'sin(90)')=='0.893997'
        requests=[]
        def provider(r):
            body=r.request.post_data_json
            requests.append(body)
            row=body['canvas']['rows'][0]
            message=body['messages'][-1]['content']
            if message=='引用':
                change={'type':'add_row','id':'new','label':'测试','tokens':[{'type':'canvas_ref','source':row['result']['id']}]}
            elif message=='拒绝':
                return r.fulfill(status=413,content_type='text/html',body='too large')
            elif message=='替换':
                return r.fulfill(json={'status':'replace','rows':[{'id':'a','tokens':[{'type':'num','value':'1'}]}]})
            else:
                change={'type':'append','row_id':row['id'],'value':'5','op':'+','label':'运费'}
            r.fulfill(json={'status':'edit','changes':[change]})
        p.route('**/api/parse',provider)
        def ask(text):
            n=p.locator('.ai-assistant:not(.ai-thinking)').count()
            p.locator('#ai-text').fill(text)
            act(p,'ai-send')
            reply=p.locator('.ai-assistant:not(.ai-thinking)').nth(n)
            reply.wait_for()
            return reply
        act(p,'ai-open')
        assert '无法保留' in ask('替换').inner_text()
        answer=ask('引用')
        assert '0.893997' in answer.inner_text()
        assert requests[-1]['canvas']['settings']['angle']=='rad'
        act(p,'settings');p.locator('#angle').select_option('deg');act(p,'close')
        answer.locator('[data-action=ai-apply]').click()
        expect(p.locator('#toast')).to_contain_text('画布内容已变化')
        assert p.locator('.result').count()==1
        act(p,'new-canvas')
        p.keyboard.type('2*(3+4')
        assert '补全' in ask('追加').inner_text()
        assert len(requests[-1]['messages'])==1
        p.locator('#ai-text').blur()
        p.keyboard.press(')')
        complete=ask('追加')
        assert '14 → 19' in complete.inner_text(),complete.inner_text()
        complete.locator('[data-action=ai-apply]').click()
        expect(p.locator('.result')).to_have_text('19')
        assert '上限' in ask('拒绝').inner_text()
        assert p.locator('#ai-text').input_value()=='拒绝'
        ask('甲'*12000);ask('乙'*10000)
        assert len(requests[-1]['messages'])==1
        pending=[]
        p.route('**/api/parse',lambda r:pending.append(r))
        p.locator('#ai-text').fill('停止测试');act(p,'ai-send')
        p.wait_for_timeout(100)
        act(p,'ai-stop')
        for route in pending:route.abort()
        expect(p.locator('#ai-text')).to_have_value('停止测试')
    print('T07 · AI stale previews, append semantics, byte budget, 413, per-canvas history and cancellation passed')


def interruptions(b):
    with b.new_context() as ctx:
        page=new(ctx)
        initial=saved(page)
        alternate=json.loads(json.dumps(initial))
        alternate['canvases'][0]['name']='不应写入'
        result=page.evaluate("""async candidate=>{
          const store=XishuStore.create(()=>{},()=>true)
          await store.load(()=>null)
          const put=IDBObjectStore.prototype.put
          IDBObjectStore.prototype.put=function(...args){
            const request=put.apply(this,args)
            if(this.name==='catalog')this.transaction.abort()
            return request
          }
          try{await store.importAll(candidate);return false}
          catch{return true}finally{IDBObjectStore.prototype.put=put}
        }""",alternate)
        assert result and saved(page)==initial
        page.reload()
        expect(page.locator('#canvas-title')).to_have_text('画布 1')
        assert saved(page)==initial
    with b.new_context() as ctx:
        ctx.add_init_script("""
         if(!sessionStorage.getItem('once')){
           sessionStorage.setItem('once','1')
           localStorage.setItem('youshu-workspaces-v2',JSON.stringify(%s))
           const put=IDBObjectStore.prototype.put
           IDBObjectStore.prototype.put=function(...args){
             if(this.name==='catalog')throw Error('模拟中断')
             return put.apply(this,args)
           }
         }"""%json.dumps(alternate))
        p=new(ctx)
        expect(p.locator('#storage-notice')).to_contain_text('未保存')
        assert json.loads(p.evaluate("localStorage.getItem('youshu-workspaces-v2')"))==alternate
        p.reload()
        expect(p.locator('#storage-notice')).to_be_hidden()
        assert saved(p)==alternate
    with b.new_context() as ctx:
        p=new(ctx)
        p.evaluate("""async()=>{
          const db=await new Promise(resolve=>{
            const req=indexedDB.open('xishu-documents',1)
            req.onsuccess=()=>resolve(req.result)
          })
          const tx=db.transaction('canvases','readwrite'), docs=tx.objectStore('canvases')
          const req=docs.openCursor()
          req.onsuccess=()=>{const item=req.result.value;item.state.settings.angle='broken';req.result.update(item)}
          await new Promise(resolve=>tx.oncomplete=resolve)
          db.close()
        }""")
        p.reload()
        expect(p.locator('#storage-notice')).to_contain_text('校验失败')
        expect(p.locator('#retry-save')).to_be_hidden()
        with p.expect_download() as event:p.locator('#download-original').click()
        assert json.loads(event.value.path().read_text())['workspace']['canvases'][0]['state']['settings']['angle']=='broken'
        p.locator('#rescue-import').click()
        load_file(p,{'format':'youshu-workspace','version':1,'workspace':initial})
        expect(p.locator('#modal')).to_be_hidden()
        assert saved(p)==initial
    print('T02 · aborted import rolled back, interrupted migration recovered original')

def edits(b):
    with b.new_context(viewport={'width':1440,'height':900}) as ctx:
        p=new(ctx)
        def revision():
            return p.evaluate("""async()=>{
              const store=XishuStore.create(()=>{},()=>true)
              await store.load(()=>null); return store.revision()
            }""")
        rev=revision()
        p.evaluate("""()=>{const buttons=document.querySelectorAll('.num')
          for(let i=0;i<100;i++) buttons[i%buttons.length].click()}""")
        p.keyboard.press('Escape')
        assert not p.locator('.token.selected,.row-active').count()
        flush(p)
        assert rev==revision()
        number=p.locator('.num').first
        number.dblclick()
        p.locator('.inline-number').fill('50')
        expect(p.locator('.result').first).to_have_text('60')
        expect(p.locator('.ref').first).to_have_text('60')
        p.locator('.inline-number').press('Escape')
        expect(p.locator('.result').first).to_have_text('115.2')
        expect(p.locator('.ref').first).to_have_text('115.2')
        assert rev==revision()
        number.dblclick()
        p.locator('.inline-number').fill('50')
        p.locator('.inline-number').press('Enter')
        flush(p)
        assert rev+1==revision()
        p.keyboard.press('Control+z')
        expect(p.locator('.result').first).to_have_text('115.2')
        slider=p.locator('.num').first
        slider.click(button='right')
        act(p,'slider')
        for value in ('55','60','75'):
            p.locator('#edit-number').fill(value)
        expect(p.locator('.result').first).to_have_text('90')
        p.keyboard.press('Escape')
        expect(p.locator('.result').first).to_have_text('115.2')
        p.keyboard.press('Control+Shift+z')
        expect(p.locator('.result').first).to_have_text('60')
        p.locator('[data-field="min"]').first.fill('11')
        p.locator('[data-field="min"]').first.press('Tab')
        expect(p.locator('[data-field="min"]').first).to_have_value('0')
        p.locator('.calc-row').first.locator('.drag').click(button='right')
        p.once('dialog',lambda d:d.accept())
        p.locator('[data-context-delete]').click()
        expect(p.locator('.ref').first).to_have_text('来源已删除')
        p.locator('.ref').first.click(button='right')
        act(p,'reconnect')
        p.locator('#restore-link').click()
        expect(p.locator('.ref').first).not_to_have_text('来源已删除')
        p.keyboard.press('Control+z')
        expect(p.locator('.ref').first).to_have_text('来源已删除')
        p.keyboard.press('Control+z')
        expect(p.locator('.ref').first).to_have_text('60')
        act(p,'settings')
        for n in ['0','12']:
            p.locator('#decimals').fill(n);p.locator('#decimals').press('Tab')
            data=backup(p)
            assert data['workspace']['canvases'][0]['state']['settings']['decimals']==int(n)
            load_file(p,data)
            expect(p.locator('#modal')).to_be_hidden()
            act(p,'settings')
            assert backup(p)==data
        act(p,'close')
        act(p,'new-canvas')
        p.keyboard.down('7')
        p.keyboard.down('7')
        p.keyboard.down('7')
        p.keyboard.up('7')
        expect(p.locator('.num')).to_have_text('777')
        p.keyboard.press('Control+z')
        assert p.locator('.num').count()==0
    print('T03–06 · repeated-key undo, 100 selections / 0 writes, valid edit / 1 write, undo/redo, graph bounds, reconnect, 0 and 12 round trips')

def concurrent_edit(b):
    with b.new_context(viewport={'width':1440,'height':900}) as ctx:
        a=new(ctx)
        act(a,'new-canvas')
        assert draft(a,'42+1')=='43'
        flush(a)
        c=new(ctx)
        c.locator('.canvas-item').first.click()
        c.locator('.num').first.dblclick()
        c.locator('.inline-number').fill('55')
        rename(a,'另一个画布')
        flush(a)
        expect(c.locator('.canvas-item').last).to_contain_text('另一个画布')
        c.locator('.inline-number').press('Enter')
        assert flush(c)
        expect(c.locator('#storage-notice')).to_be_hidden()
        ws=saved(c)
        assert ws['canvases'][0]['state']['rows'][0]['tokens'][0]['value']=='55'
        assert ws['canvases'][1]['name']=='另一个画布'
    print('T01 · two real tabs saved distinct canvases during a live draft')

def ai_limits(b):
    with b.new_context(viewport={'width':1440,'height':900}) as ctx:
        p=new(ctx)
        requests=[]
        def settings(r):
            requests.append(r.request.method)
            if r.request.method=='POST':
                return r.fulfill(status=409,json={'error':'旧配置'})
            model='initial' if len(requests)==1 else 'changed'
            r.fulfill(json={'model':model,'configured':True,'config_revision':model})
        p.route('**/api/settings',settings)
        act(p,'settings')
        expect(p.locator('#ai-model')).to_have_value('initial')
        p.locator('#ai-save-config').click()
        expect(p.locator('#ai-model')).to_have_value('changed')
        expect(p.locator('#ai-key-status')).to_contain_text('已重新载入')
        act(p,'close')
        act(p,'ai-open')
        p.evaluate("""()=>{
          const original=window.fetch
          window.fetch=(url,args)=>{
            if(url!=='/api/parse')return original(url,args)
            window.stopped=false
            return new Promise((res,rej)=>args.signal.addEventListener('abort',()=>{
              window.stopped=true;rej(args.signal.reason)
            }))
          }
        }""")
        p.locator('#ai-text').fill('第一张画布')
        act(p,'ai-send')
        act(p,'new-canvas')
        assert p.evaluate('window.stopped')
        expect(p.locator('#ai-text')).to_have_value('')
        p.locator('.canvas-item').first.click()
        expect(p.locator('#ai-text')).to_have_value('第一张画布')
    print('T07 · configuration conflict reload and canvas switch during generation passed')


with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=CHROME,headless=True,args=['--no-sandbox'])
    for check in (interruptions,edits,concurrent_edit,ai_limits,storage,recover,calc,ai):
        check(b)
    b.close()

