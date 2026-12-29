"""Снимки экрана тура на разных устройствах в tools/out: смотреть глазами.
pc_mode — телефон с включённой «Версией для ПК» (ширина страницы 980px).
"""
import os, random, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tools' / 'out'
OUT.mkdir(exist_ok=True)
URL = (ROOT / 'index.html').as_uri()
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')

SETUP = """()=>{Engine.newRun({mode:'hard',style:'coder',seed:7});const r=Engine.run;
 ['hld','parallel','h_lca','constopt','offbyone','stress'].forEach(i=>Engine.addCard(i));['qoj','thermos','o3'].forEach(a=>Engine.addArtifact(a));
 r.stageIdx=34;r.base=10;UI.screen='run';Engine.startStage();r.tour.draw.sort((a,b)=>a-b);Engine.draw(3);r.tour.active=2;
 const t=Engine.task();t.progress=190;t.bonus=5;t.bugs=2;Engine.fx=[];render()}"""
FINISH = """()=>{const r=Engine.run;r.stageIdx=33;while(!['stage_reward','gameover'].includes(r.screen)){if(r.screen==='between_tours')Engine.breakAction('sleep');
 Engine.tasks().forEach((t,i)=>t.subs.forEach((s,k)=>{if(k<6-i)s.ac=true}));r.mental=90;Engine.endTour()}Engine.fx=[];UI.sel=null;render()}"""
DEVICES = [  # имя, ширина, высота, экран, касания, мобильный viewport
    ('phone', 390, 664, (390, 844), True, True), ('small', 360, 600, (360, 740), True, True), ('landscape', 780, 360, (844, 390), True, True),
    ('pc_mode', 980, 1750, (396, 861), True, False), ('tablet', 1024, 1200, (1024, 1366), True, False), ('laptop', 1366, 700, (1366, 768), False, False)]
bad = False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for name, w, h, scr, touch, mobile in DEVICES:
        c = b.new_context(viewport={'width': w, 'height': h}, screen={'width': scr[0], 'height': scr[1]}, has_touch=touch, is_mobile=mobile)
        pg = c.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(URL); pg.screenshot(path=OUT / f'{name}_menu.png')
        pg.evaluate(SETUP); pg.wait_for_timeout(400); pg.screenshot(path=OUT / f'{name}_tour.png')
        if touch:
            pg.tap('.hand .card:nth-child(8)'); pg.wait_for_timeout(200); pg.screenshot(path=OUT / f'{name}_card.png')
        pg.evaluate(FINISH); pg.wait_for_timeout(1300); pg.screenshot(path=OUT / f'{name}_result.png')
        over = pg.evaluate('document.documentElement.scrollWidth') > w
        bad |= over or bool(errs)
        print(name, 'ШИРЕ ЭКРАНА' if over else 'ok', errs)
        c.close()
sys.exit(1 if bad else 0)
