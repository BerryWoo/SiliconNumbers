"""Run from a clean checkout after npm run build. Everything is routed locally."""
import os
import runpy
import sys
import traceback
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import Browser, Page

ROOT = Path(__file__).resolve().parents[1]
URL = 'http://xishu.test/'
CHROME = os.environ.get('XISHU_CHROME')
FIXTURE = """
window.seed=async (_,raw)=>{
 await (await window.xishuReady).flush();
 const workspace=JSON.parse(raw);
 const store=XishuStore.create(()=>{},()=>true);
 await store.load(()=>workspace);
 await store.importAll(workspace);
 sessionStorage.setItem('xishu-active',workspace.activeId);
};
window.readSaved=async()=>{
 const ready=await window.xishuReady; await ready.flush();
 const store=XishuStore.create(()=>{},()=>true);
 const {workspace}=await store.load(()=>{throw Error('empty')});
 const id=sessionStorage.getItem('xishu-active');
 if(workspace.canvases.some(c=>c.id===id))workspace.activeId=id;
 return workspace
}
"""

def offline(route, root):
    name = urlsplit(route.request.url).path.lstrip('/') or 'index.html'
    if name == 'api/settings':
        return route.fulfill(json={'configured':True,'model':'test'})
    file = (root/name).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        return route.fulfill(status=404, body='missing')
    return route.fulfill(path=file)


def run():
    new_page, goto, reload = Browser.new_page, Page.goto, Page.reload
    def new(self,*a,**kw):
        page=new_page(self,*a,**kw)
        page.set_default_timeout(6500)
        page.route("**/*",lambda r: offline(r,ROOT/'dist/web'))
        page.add_init_script(FIXTURE)
        return page
    def navigate(fn):
        def call(self,*a,**kw):
            if fn == reload:
                self.evaluate('async()=>{await (await window.xishuReady).flush()}')
            response=fn(self,*a,**kw)
            self.evaluate('async()=>{await window.xishuReady}')
            return response
        return call
    Browser.new_page=new
    Page.goto, Page.reload = navigate(goto), navigate(reload)
    failures=[]
    scripts=sorted((ROOT/'tests').glob('*.browser.py'))
    if sys.argv[1:]:
        scripts=[p for p in scripts if p.name.split('.')[0] in sys.argv[1:]]
    assert scripts
    for script in scripts:
        try:
            print('Run',script.name,flush=True)
            runpy.run_path(str(script),run_name='__main__')
        except Exception:
            traceback.print_exc()
            failures.append(script.name)
    print(len(scripts),'scripts, failed',failures)
    return int(bool(failures))

if __name__=='__main__':
    sys.exit(run())
