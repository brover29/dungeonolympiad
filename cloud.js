/* =====================================================================
   cloud.js — АККАУНТ И СОХРАНЕНИЕ В ОБЛАКЕ (Firebase)
   Гость играет как раньше: для него Firebase даже не загружается.
   Вошедший тоже играет из localStorage, но в своей ячейке (Store.slot),
   а копия уходит в Firestore, в документ saves/{uid}. Поэтому без
   интернета игра не останавливается: облако догонит, когда он появится.
   ===================================================================== */
'use strict';

/* Настройки проекта: консоль Firebase → Project settings → Your apps → Config.
   Это не секрет, их видит любой посетитель сайта: данные защищает firestore.rules.
   Пока apiKey пустой, входа в игре нет и всё работает как раньше. */
const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: '',
};
const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
const SYNC_EVERY = 15000;                    // отправлять не чаще: бесплатно 20 000 записей в день на всех игроков
const USER_KEY = 'doi_roguelike_user_v4';    // кто вошёл в этом браузере: { uid, name }
const SYNC_KEY = 'doi_roguelike_sync_v4';    // последняя сверка: { rev — номер версии в облаке, data — что там лежало, sent — что отправляли }
const NOTHING = JSON.stringify({ run: null, ach: {}, total: {}, best: 0 });

const SYNC_TEXT = {
  wait: 'сверяю с облаком…', ok: 'сохранено в облаке', off: 'нет связи с облаком, новые ходы пока хранятся в этом браузере',
  setup: 'облако не настроено: проверьте базу и правила Firestore',   // подсказка автору
};
const BAD_LOGIN = 'Почта или пароль не подходят. Если раньше входили через Google, войдите так же.';
const AUTH_ERRORS = {
  'auth/invalid-email': 'Проверьте адрес почты.',
  'auth/missing-email': 'Введите почту.',
  'auth/missing-password': 'Введите пароль.',
  'auth/weak-password': 'Слишком простой пароль: нужно хотя бы 6 символов.',
  'auth/email-already-in-use': 'Аккаунт с этой почтой уже есть. Войдите в него или нажмите «Забыли пароль?».',
  'auth/invalid-credential': BAD_LOGIN, 'auth/user-not-found': BAD_LOGIN, 'auth/wrong-password': BAD_LOGIN,
  'auth/too-many-requests': 'Слишком много попыток. Подождите несколько минут.',
  'auth/network-request-failed': 'Нет связи с сервером входа. Проверьте интернет.',
  'auth/popup-blocked': 'Браузер не дал открыть окно Google. Разрешите всплывающие окна или войдите по почте.',
  'auth/internal-error': 'Окно Google не открылось. Попробуйте ещё раз или войдите по почте.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/operation-not-supported-in-this-environment': 'Через Google можно войти только на сайте игры, а не из файла.',
  /* Эти две — подсказки автору: что-то не включено в консоли Firebase */
  'auth/unauthorized-domain': 'Адрес сайта не добавлен в Firebase: Authentication → Settings → Authorized domains.',
  'auth/operation-not-allowed': 'Этот способ входа не включён в Firebase: Authentication → Sign-in method.',
};

/* ================= Ячейки: у гостя и у каждого аккаунта свои ключи ================= */
function inSlot(slot, fn) {
  const { slot: s, onChange: f } = Store;
  Store.slot = slot; Store.onChange = null;
  try { return fn(); } finally { Store.slot = s; Store.onChange = f; }
}
const readSlot = slot => inSlot(slot, () => ({
  run: Store.get(META.saveKey, null), ach: Store.get(META.achKey, {}), total: Store.get(META.totalKey, {}), best: Store.get(META.bestKey, 0),
}));
const writeSlot = (slot, p) => inSlot(slot, () => {
  if (p.run) Store.set(META.saveKey, p.run); else Store.del(META.saveKey);
  Store.set(META.achKey, p.ach); Store.set(META.totalKey, p.total); Store.set(META.bestKey, p.best);
});
const clearSlot = slot => inSlot(slot, () => [META.saveKey, META.achKey, META.totalKey, META.bestKey, SYNC_KEY].forEach(k => Store.del(k)));

/* ================= Слияние двух копий ================= */
const sameRun = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function runLabel(run) {
  const list = buildStagesList(run.mode);
  return `${DIFFICULTIES[run.mode].name}, ${STYLES[run.style].name}. Этап ${run.stageIdx + 1} из ${list.length}: ${list[run.stageIdx].name}${run.tour ? `, ход\u00a0${run.tour.turn}` : ''}`;
}
/* here и there выросли из общей base. Счётчики складываются, достижения объединяются, рекорд — лучший.
   Забег берём тот, что изменился; если изменились оба, решает игрок: молча терять забег нельзя. */
async function mergeProfiles(base, here, there, names) {
  const total = { ...there.total };
  for (const [k, v] of Object.entries(here.total)) {
    total[k] = Array.isArray(v) ? [...new Set([...(total[k] || []), ...v])] : (total[k] || 0) + v - (base.total[k] || 0);
  }
  let run;
  if (sameRun(here.run, there.run) || sameRun(here.run, base.run)) run = there.run;
  else if (sameRun(there.run, base.run)) run = here.run;
  else if (!here.run || !there.run) run = here.run || there.run;
  else {
    const answer = await Cloud.ask('Какой забег оставить?', 'Сохранить можно только один, второй пропадёт. Достижения и рекорд объединятся в любом случае.',
      [['here', names[0], runLabel(here.run)], ['there', names[1], runLabel(there.run)]]);
    run = answer === 'here' ? here.run : there.run;
  }
  return { run, ach: { ...there.ach, ...here.ach }, total, best: Math.max(there.best, here.best) };
}

/* ================= Облако ================= */
const Cloud = {
  enabled: !!FIREBASE_CONFIG.apiKey,
  user: null,                              // { uid, name }, у гостя null
  status: 'wait',
  question: null,                          // вопрос игроку, окно рисует ui.js
  onStatus() {}, onData() {},              // ui.js подставляет свои
  queue: Promise.resolve(), timer: 0, last: 0,

  start() {
    Store.onChange = () => this.touch();
    const u = inSlot('', () => Store.get(USER_KEY, null));
    if (u) { this.user = u; Store.slot = ':' + u.uid; Engine.loadProfile(); this.sync(true); }
    /* Ушли со страницы — отправить последнее, вернулись — забрать сделанное на другом устройстве */
    document.addEventListener('visibilitychange', () => this.sync(!document.hidden));
    window.addEventListener('online', () => this.sync(true));
  },

  /* ---- Вход ---- */
  sdk() {
    if (!this.loading) {
      this.loading = Promise.all(['app', 'auth', 'firestore-lite'].map(n => import(`${FIREBASE_SDK}firebase-${n}.js`))).then(async ([app, auth, store]) => {
        const a = app.initializeApp(FIREBASE_CONFIG);
        this.fb = { ...auth, ...store, auth: auth.getAuth(a), db: store.getFirestore(a) };
        this.fb.auth.languageCode = 'ru';  // язык писем и окна Google
        await this.fb.auth.authStateReady();
        /* Игрок вышел, пока не было связи, и Firebase об этом ещё не знает */
        if (this.fb.auth.currentUser && !inSlot('', () => Store.get(USER_KEY, null))) await auth.signOut(this.fb.auth);
        this.fb.onAuthStateChanged(this.fb.auth, u => (u ? this.enter(u) : this.leave()));
        return this.fb;
      });
      this.loading.catch(() => { this.loading = null; });
    }
    return this.loading;
  },
  async signIn(kind, email, pass) {
    const fb = await this.sdk();
    if (kind === 'google') await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
    if (kind === 'login') await fb.signInWithEmailAndPassword(fb.auth, email, pass);
    if (kind === 'signup') await fb.createUserWithEmailAndPassword(fb.auth, email, pass);
    if (kind === 'forgot') await fb.sendPasswordResetEmail(fb.auth, email);
  },
  errorText(e) {
    if (e.code in AUTH_ERRORS) return AUTH_ERRORS[e.code];
    return e.code ? `Не получилось войти: ${e.code}` : 'Не получилось загрузить вход. Проверьте интернет и обновите страницу.';
  },
  enter(u) {
    const known = this.user && this.user.uid === u.uid;
    this.user = { uid: u.uid, name: u.displayName || u.email };
    inSlot('', () => Store.set(USER_KEY, this.user));
    if (known) return;                     // уже играет в этом аккаунте, start() всё сделал
    this.switchTo(':' + u.uid);
    this.sync(true);
    this.enqueue(() => this.offerGuest());
  },
  leave() {
    if (!this.user) return;
    this.user = null;
    inSlot('', () => Store.del(USER_KEY));
    this.switchTo('');
  },
  switchTo(slot, note) { Store.slot = slot; Engine.run = null; Engine.loadProfile(); this.onData(true, note); },
  async signOut() {
    const slot = Store.slot, saved = await this.sync();
    if (!saved && await this.ask('Выйти без сохранения в облако?', 'Сейчас облако недоступно. Последние ходы останутся в этом браузере и отправятся, когда вы снова войдёте здесь.',
      [['stay', 'Остаться в аккаунте', ''], ['go', 'Выйти', '']]) !== 'go') return;
    if (this.fb) await this.fb.signOut(this.fb.auth);
    this.leave();
    if (saved) clearSlot(slot);            // чтобы на чужом компьютере ничего не осталось
  },

  /* В браузере играли без аккаунта: предложить забрать этот прогресс с собой */
  async offerGuest() {
    const guest = readSlot(''), n = Object.keys(guest.ach).length;
    if (!this.user || !(guest.run || guest.best || n)) return;
    const what = [guest.run && `забег (${runLabel(guest.run)})`, n && `достижений: ${n}`, guest.best && `рекорд: ${guest.best}`].filter(Boolean).join('; ');
    if (await this.ask('Перенести прогресс гостя?', `В этом браузере играли без аккаунта: ${what}.`,
      [['yes', 'Перенести в аккаунт', 'Прогресс гостя станет вашим'], ['no', 'Не переносить', 'Он останется гостю в этом браузере']]) !== 'yes') return;
    const slot = Store.slot;
    writeSlot(slot, await mergeProfiles(JSON.parse(NOTHING), guest, readSlot(slot), ['Забег гостя', 'Забег аккаунта']));
    clearSlot('');
    this.switchTo(slot);
    this.sync();
  },
  /* options: [ответ, название, пояснение]. Первые полсекунды не отвечаем: двойной клик по
     прошлому вопросу не должен выбрать забег в следующем */
  ask(title, text, options) {
    return new Promise(done => {
      const shown = Date.now();
      this.question = { title, text, options, done: v => { if (Date.now() - shown > 500) { this.question = null; done(v); } } };
      this.onData(false);
    });
  },

  /* ---- Отправка и получение ---- */
  setStatus(s) { this.status = s; this.onStatus(); },
  enqueue(fn) { return this.queue = this.queue.then(fn).catch(e => { console.warn('Облако:', e); return false; }); },
  /* Прогресс изменился: отправить чуть позже, но не чаще раза в SYNC_EVERY */
  touch() {
    if (!this.user || this.timer) return;
    this.timer = setTimeout(() => this.sync(), Math.max(1000, this.last + SYNC_EVERY - Date.now()));
  },
  /* pull — сначала посмотреть, что в облаке. Вернёт true, если облако и браузер совпали */
  sync(pull = false) {
    clearTimeout(this.timer); this.timer = 0;
    return this.enqueue(async () => {
      if (!this.user) return false;
      try {
        const ok = await this.exchange(pull);
        if (ok) this.setStatus('ok');
        return ok;
      } catch (e) {
        console.warn('Облако:', e);
        this.setStatus(['permission-denied', 'not-found'].includes(e.code) ? 'setup' : 'off');
        if (!this.timer) this.timer = setTimeout(() => this.sync(true), 60000);
        return false;
      }
    });
  },
  async exchange(pull) {
    const slot = Store.slot, seenNow = () => inSlot(slot, () => Store.get(SYNC_KEY, { rev: 0, data: NOTHING }));
    if (seenNow().sent) pull = true;       // прошлая отправка оборвалась: сначала узнать, дошла ли она
    if (!pull && JSON.stringify(readSlot(slot)) === seenNow().data) return true;
    this.setStatus('wait');
    this.last = Date.now();
    const fb = await this.sdk(), me = fb.auth.currentUser;
    if (!me || ':' + me.uid !== slot) return false;
    const ref = fb.doc(fb.db, 'saves', me.uid);
    for (let i = 0; i < 5; i++) {
      if (pull) {
        const snap = await fb.getDoc(ref), cloud = snap.exists() ? snap.data() : { rev: 0, data: NOTHING }, seen = seenNow();
        if (cloud.rev !== seen.rev) {
          /* Если в облаке то, что мы сами отправили (ответ потерялся по дороге), сводить нечего: это и есть base */
          const here = readSlot(slot), base = JSON.parse(cloud.data === seen.sent ? cloud.data : cloud.rev ? seen.data : NOTHING);
          const merged = await mergeProfiles(base, here, JSON.parse(cloud.data), ['На этом устройстве', 'В облаке']);
          if (Store.slot !== slot) return false;   // пока сверялись, игрок вышел в соседней вкладке
          writeSlot(slot, merged);
          inSlot(slot, () => Store.set(SYNC_KEY, { rev: cloud.rev, data: cloud.data }));
          if (sameRun(here.run, merged.run)) { Engine.loadProfile(); this.onData(false); } else this.switchTo(slot, 'Забег обновлён с другого устройства');
        }
      }
      const { rev, data: known } = seenNow(), data = JSON.stringify(readSlot(slot));
      if (data === known) return true;
      inSlot(slot, () => Store.set(SYNC_KEY, { rev, data: known, sent: data }));
      /* Записать, только если в облаке всё ещё та версия, которую мы видели */
      const done = await fb.runTransaction(fb.db, async tx => {
        const snap = await tx.get(ref);
        if ((snap.exists() ? snap.data().rev : 0) !== rev) return false;
        tx.set(ref, { rev: rev + 1, data, updatedAt: fb.serverTimestamp() });
        return true;
      });
      if (done) { inSlot(slot, () => Store.set(SYNC_KEY, { rev: rev + 1, data })); return true; }
      pull = true;                         // другое устройство успело раньше: сверяемся заново
    }
    return false;
  },
};
if (Cloud.enabled) Cloud.start();
