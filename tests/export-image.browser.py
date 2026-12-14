from browser import CHROME, URL
from playwright.sync_api import sync_playwright
import base64, struct

def num(i,v,label): return {'id':i,'type':'num','value':str(v),'label':label}
def op(i,v): return {'id':i,'type':'op','value':v}
def ref(i,source): return {'id':i,'type':'ref','source':source,'label':''}
def row(i,tokens): return {'id':'r'+str(i),'resultId':'z'+str(i),'resultLabel':'金额'+str(i),'resultLinked':True,'x':1800,'y':600+(i-1)*105,'tokens':tokens}
rows=[row(1,[num('n1',900,'U5-235单价'),op('o1','×'),num('n2',26,'U5-235数量')]),row(2,[num('n3',780,'U5-225单价'),op('o2','×'),num('n4',15,'U5-225数量')]),row(3,[num('n5',1520,'i7-13700单价'),op('o3','×'),num('n6',1,'i7-13700数量')]),row(4,[num('n7',2660,'i9-13900单价'),op('o4','×'),num('n8',1,'i9-13900数量')]),row(5,[ref('p1','z1'),op('o5','+'),ref('p2','z2'),op('o6','+'),ref('p3','z3'),op('o7','+'),ref('p4','z4')])]
state={'rows':rows,'graphs':[],'settings':{'angle':'rad','decimals':6,'dark':False},'activeRow':'r1','selected':{'rowId':'r1','tokenId':'z1'}}
workspace={'activeId':'c1','canvases':[{'id':'c1','name':'导出测试','state':state}]}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=CHROME,headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1280,'height':900},accept_downloads=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(URL);page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify(x))',workspace);page.reload()
    page.evaluate('''()=>{let c=document.querySelector('#canvas');c.scrollLeft=1650;c.scrollTop=500}''')
    def export():
        page.locator('[data-action="share"]').click()
        with page.expect_download(timeout=30000) as download: page.locator('[data-action="export-image"]').click()
        item=download.value;assert item.suggested_filename=='导出测试.png';data=open(item.path(),'rb').read();assert data[:8]==b'\x89PNG\r\n\x1a\n';return data,struct.unpack('>II',data[16:24])
    def pixel_stats(data):
        encoded=base64.b64encode(data).decode()
        return page.evaluate('''async data=>{let img=new Image();img.src='data:image/png;base64,'+data;await img.decode();let c=document.createElement('canvas');c.width=img.width;c.height=img.height;let ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);let d=ctx.getImageData(0,0,c.width,c.height).data, bands=Array(5).fill(0),minX=c.width,minY=c.height,maxX=-1,maxY=-1;for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){let p=(y*c.width+x)*4;if(d[p]<235||d[p+1]<235||d[p+2]<235){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);let k=Math.floor((y-20)/105);if(k>=0&&k<5)bands[k]++}}return {bands,minX,minY,maxX,maxY,width:c.width,height:c.height}}''',encoded)
    data,(width,height)=export();stats=pixel_stats(data);print('Scrolled five-row export:',width,height,stats);assert 400<width<850 and 450<height<650;assert all(n>100 for n in stats['bands']);assert stats['minX']>=8 and stats['minY']>=8 and stats['maxX']<width-8 and stats['maxY']<height-8
    open('/tmp/xishu-cropped-five.png','wb').write(data)
    page.locator('[data-action="labels"]').click();labels=page.locator('[data-label-token]');labels.nth(0).fill('处理器特别长的项目名称需要完整呈现在图片中');page.locator('[data-action="share"]').click()
    with page.expect_download(timeout=30000) as dl: page.locator('[data-action="export-image"]').click()
    label_data=open(dl.value.path(),'rb').read();ls=pixel_stats(label_data);assert all(n>100 for n in ls['bands']) and ls['maxX']<ls['width']-8;assert page.locator('[data-label-token]').first.input_value()=='处理器特别长的项目名称需要完整呈现在图片中';print('Label-edit mode export:',ls['width'],ls['height'])
    page.locator('[data-action="labels"]').click();page.set_viewport_size({'width':390,'height':844});page.evaluate("()=>{let c=document.querySelector('#canvas');c.scrollLeft=1650;c.scrollTop=500}");mobile_data,mobile_size=export();assert 400<mobile_size[0]<850 and 450<mobile_size[1]<650 and all(n>100 for n in pixel_stats(mobile_data)['bands']);print('Mobile export:',mobile_size);page.set_viewport_size({'width':1280,'height':900})
    page.locator('[data-action="settings"]').click();page.locator('#dark').check();page.locator('[data-action="close"]').click();dark_data,dark_size=export();assert dark_size[0]<850 and dark_size[1]<650;open('/tmp/xishu-cropped-dark.png','wb').write(dark_data)
    graph_workspace={'activeId':'c1','canvases':[{'id':'c1','name':'导出测试','state':dict(state,graphs=[{'id':'g1','rowId':'r1','tokenId':'n1','min':0,'max':1000,'ymin':0,'ymax':30000,'x':2550,'y':800}])}]}
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify(x))',graph_workspace);page.reload();page.evaluate("()=>{let c=document.querySelector('#canvas');c.scrollLeft=1650;c.scrollTop=500}");graph_data,graph_size=export();assert 1050<graph_size[0]<1450 and 450<graph_size[1]<700;open('/tmp/xishu-cropped-graph.png','wb').write(graph_data)
    encoded=base64.b64encode(graph_data).decode();right_count=page.evaluate("""async data=>{let i=new Image();i.src='data:image/png;base64,'+data;await i.decode();let c=document.createElement('canvas');c.width=i.width;c.height=i.height;let x=c.getContext('2d');x.drawImage(i,0,0);let d=x.getImageData(c.width-370,0,350,c.height).data,n=0;for(let k=0;k<d.length;k+=4)if(d[k]<235||d[k+1]<235||d[k+2]<235)n++;return n}""",encoded);assert right_count>500;print('Graph included:',graph_size,'pixels:',right_count)
    edge=row(1,[num('edge',123,'边缘数据')]);edge['x']=0;edge['y']=0;edge_workspace={'activeId':'c1','canvases':[{'id':'c1','name':'导出测试','state':dict(state,rows=[edge],graphs=[],selected=None,activeRow=None)}]}
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify(x))',edge_workspace);page.reload();edge_data,edge_size=export();edge_stats=pixel_stats(edge_data);assert edge_stats['minX']>=8 and edge_stats['minY']>=8 and edge_stats['maxX']<edge_size[0]-8 and edge_stats['maxY']<edge_size[1]-8;print('Edge content has padding:',edge_size)
    farrow=row(1,[num('far',900,'远处算式')]);farrow['x']=22000;farrow['y']=18000;far_workspace={'activeId':'c1','canvases':[{'id':'c1','name':'导出测试','state':dict(state,rows=[farrow],graphs=[],selected=None,activeRow=None)}]}
    page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify(x))',far_workspace);page.reload();page.evaluate("()=>{let c=document.querySelector('#canvas');c.scrollLeft=22000;c.scrollTop=18000}");far_data,far_size=export();far_stats=pixel_stats(far_data);assert far_size[0]<500 and far_size[1]<200 and far_stats['maxX']>=0;print('Far content cropped:',far_size)
    distant=row(2,[num('distant',1,'间距测试')]);distant['x']=100;distant['y']=0;span_workspace={'activeId':'c1','canvases':[{'id':'c1','name':'导出测试','state':dict(state,rows=[farrow,distant],graphs=[],selected=None,activeRow=None)}]};page.evaluate('(x)=>seed("youshu-workspaces-v2",JSON.stringify(x))',span_workspace);page.reload();page.locator('[data-action="share"]').click();page.locator('[data-action="export-image"]').click();assert '内容范围太大' in page.locator('#toast').inner_text()
    page.locator('[data-action="new-canvas"]').click();page.locator('[data-action="share"]').click();page.locator('[data-action="export-image"]').click();assert '画布为空' in page.locator('#toast').inner_text()
    assert not errors;print('Long labels, dark mode and empty canvas passed');browser.close()
