"""Аккаунт и облако без интернета: вместо Firebase подставлена заглушка, «устройство» — отдельный профиль браузера.
python3 tools/cloud_test.py. Окно Google и firestore.rules так не проверить: их смотреть на сайте после публикации.
"""
import functools, http.server, json, os, re, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
CALL = """const call = async (op, q) => { const r = await (await fetch('https://fake.test/' + op, { method: 'POST', body: JSON.stringify(q) })).json(); if (r && r.code) throw Object.assign(new Error(r.code), r); return r; };
"""
SDK = {
    'firebase-app.js': 'export const initializeApp = c => c;',
    'firebase-auth.js': CALL + """const auth = { currentUser: JSON.parse(localStorage.getItem('fake_session')), authStateReady: async () => {} }, subs = [];
      const enter = u => { auth.currentUser = u; localStorage.setItem('fake_session', JSON.stringify(u)); subs.forEach(f => f(u)); };
      export const getAuth = () => auth, onAuthStateChanged = (a, f) => { subs.push(f); f(a.currentUser); }, signOut = async () => enter(null);
      export const signInWithEmailAndPassword = async (a, email, pass) => enter(await call('login', { email, pass }));
      export const createUserWithEmailAndPassword = async (a, email, pass) => enter(await call('signup', { email, pass }));
      export class GoogleAuthProvider {}
      export const signInWithPopup = async (a, p) => { if (p instanceof GoogleAuthProvider) enter(await call('signup', { email: 'google@test.kz', pass: 'google' })); };""",
    'firebase-firestore-lite.js': CALL + """const snap = d => ({ exists: () => !!d, data: () => d });
      export const getFirestore = () => ({}), doc = (db, col, id) => id, serverTimestamp = () => 0, getDoc = async id => snap(await call('get', { id }));
      export const runTransaction = async (db, fn) => { let was, put; const id = db.id;
        const res = await fn({ get: async id => { was = await call('get', { id }); return snap(was); }, set: (id, d) => { put = { id, d }; } });
        if (put) await call('put', { ...put, rev: was ? was.rev : 0 }); return res; };""",
}


class Site(http.server.SimpleHTTPRequestHandler):
    key = 'test'
    def do_GET(self):
        if not self.path.startswith('/cloud.js'): return super().do_GET()
        body = re.sub(r"apiKey: '[^']*'", f"apiKey: '{self.key}'", (ROOT / 'cloud.js').read_text(encoding='utf-8')).encode()
        self.send_response(200); self.send_header('Content-Type', 'text/javascript; charset=utf-8'); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass


users, docs, net = {}, {}, {'on': True, 'puts': 0, 'lose': False}
def backend(route):
    if not net['on']: return route.abort()
    op, q = route.request.url.split('/')[-1], json.loads(route.request.post_data)
    if op == 'get': r = docs.get(q['id'])
    elif op == 'put':
        r = {'code': 'aborted'} if docs.get(q['id'], {'rev': 0})['rev'] != q['rev'] else None
        if not r: docs[q['id']] = q['d']; net['puts'] += 1
        if net['lose']: net['lose'] = False; return route.abort()   # запись дошла, а ответ потерялся
    elif op == 'signup' and q['email'] in users: r = {'code': 'auth/email-already-in-use'}
    elif op == 'signup': users[q['email']] = q['pass']; r = {'uid': f'u{len(users)}', 'email': q['email']}
    else: r = {'uid': f"u{list(users).index(q['email']) + 1}", 'email': q['email']} if users.get(q['email']) == q['pass'] else {'code': 'auth/invalid-credential'}
    route.fulfill(headers={'Access-Control-Allow-Origin': '*'}, content_type='application/json', body=json.dumps(r))


bad, errs = [], []
def check(name, ok):
    print('ok    ' if ok else 'ОШИБКА', name)
    if not ok: bad.append(name)
site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Site, directory=str(ROOT)))
threading.Thread(target=site.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{site.server_port}/index.html'
RUN = "JSON.stringify((UI.screen==='menu'&&Engine.load(),Engine.run))"
saved = lambda uid='u1': json.loads(docs[uid]['data'])

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    def device():
        c = b.new_context(); c.sdk = []
        def sdk(route): c.sdk.append(route.request.url); route.fulfill(headers={'Access-Control-Allow-Origin': '*'}, content_type='text/javascript', body=SDK[route.request.url.split('/')[-1]])
        c.route('https://www.gstatic.com/firebasejs/**', sdk); c.route('https://fake.test/**', backend)
        pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto(URL); return pg
    def account(pg, button, mail='a@test.kz', pw='secret'):
        pg.click('[data-v=acc]'); pg.fill('#acc-email', mail); pg.fill('#acc-pass', pw); pg.click(button)
    def sync(pg, pull='false'): pg.evaluate(f'void Cloud.sync({pull})'); pg.wait_for_function("Cloud.status==='ok'||Cloud.question")
    def answer(pg, v): pg.wait_for_selector(f'[data-act=answer][data-v={v}]'); pg.wait_for_timeout(600); pg.click(f'[data-act=answer][data-v={v}]'); pg.wait_for_function("Cloud.status==='ok'&&!Cloud.question")
    def turns(pg, n): pg.evaluate("n=>{Engine.load();UI.screen='run';if(Engine.run.screen==='prep')Engine.startStage('normal');for(let i=0;i<n;i++)Engine.typeCode()||Engine.endTurn();render()}", n)
    LOGIN, SIGNUP = '#acc-form button:not([data-acc])', '[data-acc=signup]'

    Site.key = ''; a = device(); check('без настроек Firebase входа в меню нет', not a.query_selector('.acc') and not errs); a.context.close(); Site.key = 'test'
    a = device(); a.evaluate("Engine.newRun({mode:'hard',seed:5});Engine.unlock('hundred')"); turns(a, 3); guest = a.evaluate(RUN); a.evaluate("act('menu')")
    check('гость: Firebase не загружается, ключи прежние', not a.context.sdk and a.evaluate("localStorage.getItem('doi_roguelike_save_v4')") == guest)
    account(a, LOGIN); a.wait_for_function("/не подходят/.test(document.getElementById('acc-msg').textContent)"); check('ошибка входа не стирает почту', a.input_value('#acc-email') == 'a@test.kz'); a.click('[data-act=close]')
    account(a, SIGNUP); answer(a, 'yes'); sync(a)
    check('прогресс гостя перешёл в аккаунт и в облако', a.evaluate(RUN) == guest and saved()['run'] == json.loads(guest) and saved()['ach'] == {'hundred': True} and a.evaluate("localStorage.getItem('doi_roguelike_save_v4')") is None)

    c = device(); account(c, LOGIN); c.wait_for_selector('[data-act=continue]'); c.click('[data-act=continue]'); check('второе устройство продолжает тот же забег', c.evaluate(RUN) == guest)
    turns(c, 6); moved = c.evaluate(RUN); sync(c); a.click('[data-act=continue]'); sync(a, 'true'); check('первое получило ходы второго', a.evaluate('UI.screen') == 'menu' and a.evaluate(RUN) == moved)
    a.reload(); check('после перезагрузки сразу в аккаунте', 'a@test.kz' in a.inner_text('.acc'))

    wins = saved()['total']['runs']; net['lose'] = True; a.evaluate("Engine.newRun({seed:8})"); a.evaluate('Cloud.sync()'); lost = a.evaluate('Cloud.status'); turns(a, 2); sync(a)
    check('ответ сервера потерялся: без лишних вопросов и двойного счёта', lost == 'off' and not a.evaluate('Cloud.question') and saved()['total']['runs'] == wins + 1 and a.evaluate(RUN) == json.dumps(saved()['run'], ensure_ascii=False, separators=(',', ':')))
    sync(c, 'true'); net['on'] = False; turns(a, 4); mine = a.evaluate(RUN); a.evaluate('Cloud.sync()'); check('без сети: игра идёт, меню об этом говорит', a.evaluate('Cloud.status') == 'off'); net['on'] = True
    turns(c, 2); c.evaluate("Engine.unlock('five')"); sync(c); sync(a); answer(a, 'here')
    check('два разных забега: остался выбранный, достижения объединились', saved()['run'] == json.loads(mine) and set(saved()['ach']) == {'hundred', 'five'})
    sync(c, 'true'); check('второе устройство приняло выбор', c.evaluate(RUN) == mine)

    n = net['puts']; c.evaluate('Cloud.last=0'); turns(c, 1); c.wait_for_timeout(1500); check('ход уходит в облако сам', net['puts'] == n + 1)
    for i in range(40): c.evaluate(f'Engine.setActive({i % 3})'); c.wait_for_timeout(40)
    check('частые ходы не тратят лимит записей', net['puts'] == n + 1)

    turns(c, 1); last = c.evaluate(RUN); c.evaluate("act('menu')"); c.wait_for_function("Cloud.status==='wait'"); c.wait_for_function("Cloud.status==='ok'"); check('выход в меню отправляет сразу', saved()['run'] == json.loads(last))
    c.context.route('https://www.gstatic.com/firebasejs/**', lambda r: r.abort()); c.reload(); c.wait_for_function("Cloud.status==='off'"); c.click('[data-act=signOut]'); c.wait_for_function('!Cloud.user')
    c.context.unroute('https://www.gstatic.com/firebasejs/**'); c.context.route('https://www.gstatic.com/firebasejs/**', lambda r: r.fulfill(headers={'Access-Control-Allow-Origin': '*'}, content_type='text/javascript', body=SDK[r.request.url.split('/')[-1]]))
    c.reload(); c.click('[data-v=acc]'); c.wait_for_timeout(300); check('вышел без связи: сам обратно не вошёл', c.evaluate('!Cloud.user&&!Cloud.fb.auth.currentUser')); c.context.close()

    sync(a, 'true'); a.click('[data-act=signOut]'); a.wait_for_function('!Cloud.user'); a.wait_for_timeout(100)
    check('выход: снова гость, чужих данных в браузере нет', 'гость' in a.inner_text('.acc') and not a.evaluate("Object.keys(localStorage).some(k=>k.startsWith('doi')&&k.includes(':'))") and not a.evaluate('Engine.hasSave()'))
    a.click('[data-v=acc]'); a.click('[data-acc=google]'); a.wait_for_function('!!Cloud.user'); sync(a)
    check('вход через Google; у другого аккаунта свой прогресс', a.evaluate('Cloud.user.uid') == 'u2' and not a.evaluate('Engine.hasSave()') and a.evaluate('Object.keys(Engine.ach).length') == 0)
check('без ошибок JS', not errs); print(*errs[:3], sep='\n')
sys.exit(1 if bad else 0)
