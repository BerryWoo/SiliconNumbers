"""Repeatable UI samples. Timing gates are opt-in for slower machines."""
import json
import os
import statistics
from playwright.sync_api import sync_playwright
from browser import CHROME, URL, ROOT, FIXTURE, offline

KEY = 'youshu-workspaces-v2'

def page_for(ctx):
    page=ctx.new_page()
    page.route("**/*", lambda r: offline(r,ROOT/'dist/web'))
    page.add_init_script(FIXTURE)
    page.goto(URL)
    return page

def act(p, name):
    p.locator(f'[data-action="{name}"]:visible').first.click()

def drag(p):
    return p.evaluate("""async()=>{
      const emit=(target,type,x)=>target.dispatchEvent(new PointerEvent(type,{
        clientX:x,clientY:100,pointerId:25,buttons:1,bubbles:true,cancelable:true
      }))
      const first=document.querySelector('[data-row]')
      const start=first.style.left
      emit(first.querySelector('[data-move-row]'),'pointerdown',100)
      const raf=window.requestAnimationFrame.bind(window)
      const times=[]
      for(let i=0;i<100;i++){
        await new Promise(raf)
        const callbacks=[]
        window.requestAnimationFrame=fn=>callbacks.push(fn)
        const t=performance.now()
        try{
          emit(document,'pointermove',145+i)
          for(const fn of callbacks)fn(t)
          void document.body.offsetHeight
          times.push(+(performance.now()-t).toFixed(2))
        }finally{window.requestAnimationFrame=raf}
      }
      const moved=first.style.left!==start
      emit(document,'pointercancel',244)
      return {moved,restored:document.querySelector('[data-row]').style.left===start,
         samples:times.length,p95_ms:times.sort((a,b)=>a-b)[94],max_ms:times[99]}
    }""")

def bench(browser):
    # 切换夜间模式经过当前版本的 checkpoint 和 render。读取 offsetHeight 强制布局。
    results = {}
    with browser.new_context(viewport={'width': 1440, 'height': 900}) as ctx:
        p = page_for(ctx)
        for kind, n in [('independent', 100), ('chain', 25), ('chain', 50), ('chain', 100),
                        ('chain', 200), ('double', 10), ('double', 13)]:
            p.evaluate("""async ([key, kind, n]) => {
              const ws = await readSaved(), s = ws.canvases[0].state;
              s.selected=s.activeRow=null;
              s.graphs=[];
              s.rows=Array.from({length:n}, (_, i) => {
                const num = {id:'n'+i, type:'num', value:'1', label:''};
                const ref = {type:'ref', source:'z'+(i-1), label:''};
                const fromPrev = i>0 && kind!=='independent';
                return {id:'r'+i, resultId:'z'+i, resultLabel:'', resultLinked:false, x:30, y:30+i*105,
                  tokens:[fromPrev?{...ref, id:'a'+i}:{...num, id:'a'+i},{id:'o'+i, type:'op', value:'+'},
                          fromPrev && kind==='double'?{...ref, id:'b'+i}:num]};
              });
              await seed(key, JSON.stringify(ws));
            }""", [KEY, kind, n])
            p.reload()
            act(p, 'settings')
            times = p.evaluate("""() => {
              const box = document.querySelector('#dark'), times=[];
              for(let i=0;i<9;i++) {
                const t=performance.now(); box.click(); void document.body.offsetHeight;
                if (i>=2) times.push(+(performance.now()-t).toFixed(1));
              }
              return times;
            }""")
            results[f'{kind}_{n}'] = {'ms': times, 'median_ms': statistics.median(times),
                                     'last': p.locator('.result').last.inner_text()}
            if n == 200:
                act(p, "close")
                results["drag"]=drag(p)
    return results


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=CHROME,headless=True,args=['--no-sandbox'])
    results=bench(browser)
    print(json.dumps({'browser':browser.version,**results},ensure_ascii=False))
    browser.close()
    assert results['chain_200']['last']=='201'
    assert results['drag']['moved'] and results['drag']['restored']
    if os.environ.get('XISHU_BENCH_GATE'):
        assert results['chain_200']['median_ms']<=50
        assert results['drag']['p95_ms']<=16
