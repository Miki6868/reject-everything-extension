import asyncio, pathlib, functools, http.server, threading, tempfile, sys, time
from playwright.async_api import async_playwright
HERE=pathlib.Path(__file__).resolve().parent
EXT=str(HERE.parent/'extension')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(Q,directory=str(HERE/'pages')))
threading.Thread(target=srv.serve_forever,daemon=True).start()
async def main():
    async with async_playwright() as p:
        c=await p.chromium.launch_persistent_context(tempfile.mkdtemp(),channel='chromium',headless=True,
            args=[f'--disable-extensions-except={EXT}',f'--load-extension={EXT}'])
        sw=c.service_workers[0] if c.service_workers else await c.wait_for_event('serviceworker')
        for name,wait in [('full',60),('paywall',8),('innocent',8),('wrapper',8),('iframe',12),('funding',15),('onetrust',18),('reload',9),('broken',8),('bigvendors',20),('confirm',6),('byclass',6),('behind',9),('nosave',9),('folded',20),('latelist',22),('tall',40)]:
            pg=await c.new_page(); errs=[]
            pg.on('pageerror',lambda e:errs.append(str(e)))
            await pg.goto(f'http://127.0.0.1:8765/{name}.html'); t=time.time()
            if name in ('reload','broken'):
                words={'reload':'Rejection saved','broken':'Could not reject everything'}[name]
                await pg.wait_for_function(f"document.documentElement.textContent.includes('{words}')",timeout=20000,polling=100)
                print('NOTICE shown',name)
            if name in ('full','funding','onetrust','bigvendors'):
                sel={'full':'#cmp','funding':'.fc-consent-root','onetrust':'#onetrust-consent-sdk','bigvendors':'#onetrust-consent-sdk'}[name]
                await pg.wait_for_function(f"(e => e && getComputedStyle(e.closest('[data-re-veil]') || e).opacity === '0')(document.querySelector('{sel}'))",timeout=20000,polling=20)
                await pg.wait_for_function('window.saved===true',timeout=60000,polling=50)
                print('TIME',name,'%.1fs'%(time.time()-t))
            if name=='full':
                await pg.wait_for_function('window.saved===true',timeout=wait*1000); print('saved after %.1fs'%(time.time()-t))
            await pg.wait_for_timeout(3000 if name=='full' else wait*1000)
            print(name,'accepted clicked:',await pg.evaluate('!!window.accepted'),'errors:',errs)
            assert not await pg.evaluate('!!window.accepted') and not errs, name
            if name=='full': assert not await pg.evaluate('!!window.trap') and not await pg.evaluate('Object.values(S).some(o=>Object.values(o).some(Boolean))')
            if name=='paywall': assert await pg.evaluate("getComputedStyle(document.querySelector('.cookie-wall')).opacity")=='1'
            if name in ('innocent','wrapper'): assert await pg.evaluate('a.checked'), name
            if name=='iframe': assert await pg.evaluate('window.res')=={'objected':2,'consent':False}
            if name=='onetrust':
                print('onetrust:',await pg.evaluate('({saved:window.saved,objected,vendorOn,trail})'))
                assert await pg.evaluate('window.saved && window.objected && !window.vendorOn')
            if name not in ('innocent','wrapper'):
                tid=(await sw.evaluate('chrome.tabs.query({active:true,lastFocusedWindow:true})'))[0]['id']
                got=await sw.evaluate(f"chrome.storage.session.get('tab:{tid}')")
                outcomes=[r['outcome'] for r in got.get(f'tab:{tid}',{}).get('reports',[])]
                print('REPORT',name,outcomes)
                assert outcomes, 'no report for '+name
            if name=='bigvendors':
                left=await pg.evaluate('Object.values(V).filter(Boolean).length')
                print('BIG vendors left on:',left,'report:',got[f'tab:{tid}']['reports'][-1]['outcome'],'trail:',await pg.evaluate('window.trail'))
                assert left==0 and got[f'tab:{tid}']['reports'][-1]['outcome']=='done' and 'filter' not in await pg.evaluate('window.trail')
            if name=='onetrust':
                badge=await sw.evaluate(f'chrome.action.getBadgeText({{tabId:{tid}}})')
                view=await c.new_page()
                await view.add_init_script(f"const q=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=async()=>(await q({{}})).filter(t=>t.id==={tid})")
                await view.goto(f"chrome-extension://{sw.url.split('/')[2]}/src/popup.html"); await view.wait_for_timeout(1500)
                text=await view.inner_text('body'); await view.close()
                print('ALWAYS listed:',all(x in text for x in ('no switch to refuse them (2)','Strictly Necessary Cookies','Link different devices')))
                assert 'no switch to refuse them (2)' in text and 'Link different devices' in text
                print('LEGEND badge',repr(badge),'| note shown:','Not a problem' in text,'| legend:','Legend' in text)
                assert badge=='✓' and 'Not a problem' in text and '46, 278, 315' in text and 'Legend' in text
            if name in ('confirm','byclass','behind','nosave'):
                last=got[f'tab:{tid}']['reports'][-1]
                saved=await pg.evaluate('window.saved'); trail=await pg.evaluate('window.trail')
                print('SAVE',name,'saved:',saved,'| outcome:',last['outcome'],'| already off:',last.get('leftOff'),'| trail:',trail)
                if name=='nosave': assert not saved and last['outcome']=='no-save-button'
                else: assert saved and last['outcome']=='done' and last['leftOff']==2 and trail==(['banner-reject'] if name=='behind' else [])
            if name=='folded':
                left=await pg.evaluate('Object.values(V).filter(Boolean).length')
                views=got[f'tab:{tid}']['reports'][-1].get('views')
                print('FOLDED vendors left on:',left,'| views:',views)
                assert left==0 and sum(v['seen'] for v in views)==40 and sum(v['on'] for v in views)==40
            if name=='latelist':
                left=await pg.evaluate('Object.values(V).filter(Boolean).length')
                reports=got[f'tab:{tid}']['reports']
                print('LATE vendors left on:',left,'| reports:',len(reports),'| views:',reports[-1].get('views'))
                assert left==0 and len(reports)==1 and 'Company 1' in reports[-1]['details']
            if name=='tall':
                left=await pg.evaluate('Object.values(V).filter(Boolean).length')
                last=got[f'tab:{tid}']['reports'][-1]
                print('TALL vendors left on:',left,'| outcome:',last['outcome'],'| views:',last.get('views'))
                assert left==0 and last['views'][-1]['last']=='Company 33'
            if name=='funding': assert await pg.evaluate('window.saved && !Object.values(S).some(o=>Object.values(o).some(Boolean))')
            if name=='full':
                print('early reject-all used:',await pg.evaluate('!!window.trap'))
                print('left on:',await pg.evaluate('Object.fromEntries(Object.entries(S).map(([k,v])=>[k,Object.values(v).filter(Boolean).length]))'))
            if name=='funding': print('funding saved:',await pg.evaluate('window.saved'),'trail:',await pg.evaluate('window.trail'),'state:',await pg.evaluate('JSON.stringify(S)'))
            if name=='iframe': print('frame result:',await pg.evaluate('window.res'))
            if name in ('innocent','wrapper'): print('checkbox still ticked:',await pg.evaluate('a.checked'))
        data=await sw.evaluate('chrome.storage.session.get(null)'); print(data)
        later=await c.new_page(); await later.goto('http://127.0.0.1:8765/innocent.html'); await later.wait_for_timeout(3000)
        tid=(await sw.evaluate('chrome.tabs.query({active:true,lastFocusedWindow:true})'))[0]['id']
        badge=await sw.evaluate(f'chrome.action.getBadgeText({{tabId:{tid}}})')
        view=await c.new_page()
        await view.add_init_script(f"const q=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=async()=>(await q({{}})).filter(t=>t.id==={tid})")
        await view.goto(f"chrome-extension://{sw.url.split('/')[2]}/src/popup.html"); await view.wait_for_timeout(1500)
        text=await view.inner_text('body')
        kept=[k for k in await sw.evaluate('chrome.storage.local.get(null)') if k.startswith('site:')]
        print('NO HISTORY badge',repr(badge),'| saved sites:',kept,'| private reminder:','Off in private windows' in text)
        assert badge=='' and kept==[] and 'Saved report' not in text and 'Off in private windows' in text
        await view.close()
        ext=sw.url.split('/')[2]; pop=await c.new_page()
        await pop.set_viewport_size({'width':344,'height':520})
        # popup asks for the active tab, so point it at the mock CMP tab for the screenshot
        await pop.add_init_script("""const q=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=async()=>(await q({})).filter(t=>(t.url||'').includes('full.html'))""")
        pop.on('pageerror',lambda e:print('popup error',e)); pop.on('console',lambda m:print('popup console',m.text))
        await pop.goto(f'chrome-extension://{ext}/src/popup.html'); await pop.wait_for_timeout(1500)
        print(repr(await pop.inner_text('body')))
        await pop.screenshot(path=str(pathlib.Path(tempfile.gettempdir())/'popup.png'))
        await c.close()
        print('ALL CHECKS PASSED')
asyncio.run(main())
