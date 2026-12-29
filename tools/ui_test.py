"""Случайные клики по настоящему интерфейсу, ноутбук и телефон по очереди.
Проверяет: ошибки JS, суммы баллов, целостность колоды, зависания, сохранение.
python3 tools/ui_test.py [число забегов]. «unfinished» — просто кончился лимит кликов.
"""
import os, random, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tools' / 'out'
OUT.mkdir(exist_ok=True)
URL = (ROOT / 'index.html').as_uri()
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')

random.seed(4)
RUNS = int(sys.argv[1]) if len(sys.argv) > 1 else 4
failed = False
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1366,'height':768}); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
    pg.goto(URL); pg.screenshot(path=OUT / '1menu.png')
    pg.fill('#seed','12345'); pg.click('[data-act=mode][data-v=hard]'); assert pg.input_value('#seed')=='12345'
    pg.click('[data-act=new] >> nth=0'); pg.screenshot(path=OUT / '2prep.png')
    pg.click('[data-act=start][data-v=normal]'); pg.wait_for_timeout(500); pg.screenshot(path=OUT / '3tour.png')
    # save / reload determinism
    s=pg.evaluate("JSON.stringify(Engine.run)"); pg.reload(); pg.click('[data-act=continue]'); assert pg.evaluate("JSON.stringify(Engine.run)")==s
    # full fuzz by DOM clicks, several runs
    seen={}
    for run in range(RUNS):
        pg.set_viewport_size({'width':390,'height':700} if run%2 else {'width':1366,'height':768})
        for i in range(2500):
            r=pg.evaluate("""([a,cheat])=>{const scr=UI.screen==='menu'?'menu':Engine.run.screen;
              if(cheat&&scr==='tour'&&Math.random()<.25){const t=Engine.task();t.bonus=20;t.progress+=250;Engine.run.mental=Math.max(60,Engine.run.mental);render();}
              if(scr==='tour'){const bad=!Engine.run.pick&&(Engine.tasks().some(t=>t.subs.reduce((x,s)=>x+s.pts,0)!==100||t.subs.length<4||t.subs.length>8||t.subs.some(s=>s.tier>20)||t.progress<0||isNaN(t.progress))||Engine.run.tour.hand.length>handLimit(Engine.run)||Engine.run.tour.focus<0);if(bad)throw new Error('invariant '+JSON.stringify(Engine.run.tour)+JSON.stringify(Engine.tasks()))
               const T=Engine.run.tour,all=[...T.hand,...T.draw,...T.discard,...T.exhaust];if(!Engine.run.pick&&(new Set(all).size!==all.length||all.length!==Engine.run.deck.length))throw new Error('piles '+all.length+' '+Engine.run.deck.length)}
              if(['gameover','victory'].includes(scr))return scr;
              const l=[...document.querySelectorAll('[data-act]')].filter(b=>!b.disabled&&!['menu','modal','dropMode','continue','mode','style','mod'].includes(b.dataset.act)&&!b.classList.contains('off')&&!b.classList.contains('veil'));
              if(scr==='tour'&&!Engine.run.pick&&Math.random()<.05){document.querySelector('[data-act=dropMode]')?.click();return scr}const m=l.filter(b=>b.closest('.modal'));const L=m.length?m:l;if(!L.length)throw new Error('stuck '+scr);
              let c=L.find(b=>b.dataset.act==='submit'&&Math.random()<.7)||L[Math.floor(a*L.length)];
              if(c.dataset.act==='nextStage'&&L.length>1&&Math.random()<.8)c=L[0];c.click();return scr}""",[random.random(),run%3!=0])
            if r in('stage_reward','between_tours') and r not in seen: seen[r]=1; pg.wait_for_timeout(1700); pg.screenshot(path=OUT / f'{r}.png',full_page=True)
            if r=='tour' and run==1 and i>600 and 'mid' not in seen and pg.evaluate("Engine.run.screen==='tour'&&Engine.run.tour.hand.length>6&&!Engine.run.pick"): seen['mid']=1; pg.wait_for_timeout(2500); pg.screenshot(path=OUT / 'mid.png')
            if r in('gameover','victory'):break
            if errs:break
        seen[r]=seen.get(r,0)+1
        if errs:break
        if r in('gameover','victory'):
            pg.wait_for_timeout(100); pg.screenshot(path=OUT / f'{r}.png'); pg.click('[data-act=menu]'); assert pg.query_selector('[data-act=continue]') is None
            pg.click(f"[data-act=mode][data-v={['base','hard','realism'][run%3]}]"); pg.fill('#seed',''); pg.click('[data-act=new] >> nth=0')
        else: print('unfinished',r); 
    failed = bool(errs)
    print(seen,'ERR',errs[:3], pg.evaluate("Object.keys(Engine.ach)"))
    pg.set_viewport_size({'width':390,'height':844}); pg.evaluate("Engine.newRun({mode:'realism',style:'theorist',seed:7});UI.screen='run';Engine.startStage('normal');render()"); pg.wait_for_timeout(400); pg.screenshot(path=OUT / 'mob.png')
    print('overflow',pg.evaluate("document.documentElement.scrollWidth"))
sys.exit(1 if failed else 0)
