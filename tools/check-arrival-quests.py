"""Verify arrival quests through the two playable scenes."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
from qa_browser import launch_chrome


def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('--url',default='http://127.0.0.1:8000/')
    cli.add_argument('--touch',action='store_true')
    cli.add_argument('--landmarks',action='store_true')
    cli.add_argument('--retry',action='store_true')
    args=cli.parse_args()
    out=Path('qa/arrival-quests')
    out.mkdir(parents=True,exist_ok=True)
    name='touch' if args.touch else 'desktop'
    with sync_playwright() as pw:
        browser=launch_chrome(pw)
        page=browser.new_page(viewport={'width':844,'height':390} if args.touch else {'width':1280,'height':720},
                              has_touch=args.touch,is_mobile=args.touch)
        cdp=page.context.new_cdp_session(page)
        errors=[]; campus_requests=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m: errors.append(m.text) if m.type=='error' and not (
            args.retry and 'net::ERR_FAILED' in m.text and '/ctgu/native/gate.js' in m.location.get('url','')
        ) else None)
        page.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
        page.on('request',lambda r:campus_requests.append(r.url) if '/regions/ctgu/' in r.url else None)
        def tap(selector):
            el=page.locator(selector)
            (el.tap if args.touch else el.click)()
        def status(id):
            return page.evaluate("id=>localStorage.getItem('yichang-online:quest:'+id)",id)
        def shot(label):
            page.screenshot(path=out/(name+'-'+label+'.jpg'),type='jpeg',quality=92)
        page.goto(args.url,wait_until='domcontentloaded')
        page.wait_for_selector('#loading',state='hidden',timeout=35000)
        tap('#quests')
        assert page.locator('#quest-count').inner_text()=='0 / 2 已完成'
        tap('[data-quest=erma] button')
        tap('[data-quest=ctgu] button')
        assert status('erma')==status('ctgu')=='active'
        shot('tasks')
        tap('[data-quest=erma] button')
        page.wait_for_function("localStorage.getItem('yichang-online:quest:erma')==='complete'",timeout=25000)
        assert page.locator('#guide').get_attribute('aria-pressed')=='false' and not campus_requests
        # The position HUD is throttled to 120 ms. Sample the settled street pose.
        page.wait_for_timeout(180)
        position=page.locator('#scene').evaluate('s=>[s.dataset.x,s.dataset.z]')
        page.evaluate("window.gameCanvas=document.querySelector('#scene'); window.gameView=document.querySelector('#view')")
        if args.retry:
            page.route('**/ctgu/native/gate.js', lambda request: request.abort(), times=1)
        tap('#quests')
        tap('[data-quest=ctgu] button')
        if args.retry:
            page.locator('#region-retry').wait_for(timeout=12000)
            assert page.locator('#scene').get_attribute('data-area')=='street'
            tap('#region-retry')
        page.locator('#scene[data-area=ctgu]').wait_for(timeout=85000)
        assert len(page.frames)==1
        assert page.evaluate("gameCanvas===document.querySelector('#scene') && gameView===document.querySelector('#view')")
        assert page.locator('#route-label').inner_text()=='三峡大学 · 校园漫游'
        assert status('ctgu')=='active'
        shot('campus')
        view=page.locator('#scene').get_attribute('data-view')
        tap('#view')
        page.wait_for_function("view=>gameCanvas.dataset.view!==view",arg=view)
        tap('#view')
        page.wait_for_function("view=>gameCanvas.dataset.view===view",arg=view)
        if args.touch:
            b=page.locator('[data-move=KeyW]').bounding_box()
            cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':b['x']+b['width']/2,'y':b['y']+b['height']/2}]})
        else:
            page.locator('#scene').focus()
            page.keyboard.down('KeyW')
        try:
            page.wait_for_function("localStorage.getItem('yichang-online:quest:ctgu')==='complete'",timeout=16000)
        finally:
            if args.touch: cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
            else: page.keyboard.up('KeyW')
        assert '任务完成' in page.locator('#notice').inner_text()
        shot('arrived')
        if args.landmarks:
            for stop, label in [('square','求索广场'), ('south-gate','南门'), ('west-second-gate','西二门'),
                                ('humanities','文科楼群'), ('gym-court','大学生体育馆'), ('training-bank','综合训练馆')]:
                tap('#quests')
                destination=page.locator('#campus-destination')
                destination.locator(f'option[value="{stop}"]').wait_for(state='attached',timeout=20000)
                destination.select_option(stop)
                tap('#campus-landmarks button')
                page.locator('#region-load').wait_for(state='hidden',timeout=45000)
                page.wait_for_function("name=>document.querySelector('#area').textContent.includes(name)", arg=label)
                assert len(page.frames)==1 and page.evaluate("gameCanvas===document.querySelector('#scene')")
        tap('#home-guide')
        page.locator('#scene[data-area=street]').wait_for()
        returned=page.locator('#scene').evaluate('s=>[s.dataset.x,s.dataset.z]')
        assert returned==position,(position,returned)
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('#loading',state='hidden',timeout=35000)
        tap('#quests')
        assert page.locator('#quest-count').inner_text()=='2 / 2 已完成'
        assert not errors,errors
        print(name,position,'2 / 2 complete; reloaded; campus requests',len(campus_requests))
        (out/(name+'.json')).write_text(json.dumps({'street':position,'campusRequests':len(campus_requests),'persisted':2,'errors':errors},indent=2),encoding='utf8')
        browser.close()


if __name__=='__main__':
    main()
