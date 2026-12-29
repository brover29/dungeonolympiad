"""Сохранение из прошлой версии должно открываться в новой.
python3 tools/save_test.py [коммит, по умолчанию HEAD]: берёт игру из коммита, начинает там забег
и продолжает его в рабочей папке. Запускать до коммита своих изменений.
"""
import os, random, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tools' / 'out'
OUT.mkdir(exist_ok=True)
URL = (ROOT / 'index.html').as_uri()
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')

import subprocess, tempfile
REV = sys.argv[1] if len(sys.argv) > 1 else 'HEAD'
FILES = [f for f in subprocess.check_output(['git', 'ls-tree', '--name-only', REV], cwd=ROOT, text=True).split() if f.endswith(('.html', '.css', '.js'))]
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    for f in FILES:
        (Path(tmp) / f).write_bytes(subprocess.check_output(['git', 'show', f'{REV}:{f}'], cwd=ROOT))
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto((Path(tmp) / 'index.html').as_uri())
    pg.evaluate("Engine.newRun({style:'theorist',seed:3});Engine.run.stageIdx=4;Engine.startStage('normal');Engine.endTurn()")
    data = pg.evaluate("JSON.stringify({...localStorage})")
    pg.goto(URL)
    pg.evaluate("d=>{for(const[k,v]of Object.entries(JSON.parse(d)))localStorage.setItem(k,v)}", data)
    pg.reload(); pg.click('[data-act=continue]')
    pg.evaluate("""()=>{const all=()=>{let g=0;while(Engine.run.screen==='tour'&&g++<20)Engine.endTurn()};
      const t=Engine.task();t.progress=400;t.bonus=1;Engine.push();all();if(Engine.run.screen==='between_tours')Engine.breakAction('sleep');all();render()}""")
    screen = pg.evaluate('Engine.run.screen')
    ok = not errs and screen in ('gameover', 'stage_reward')
    print('ok' if ok else 'ОШИБКА', screen, errs)
sys.exit(0 if ok else 1)
