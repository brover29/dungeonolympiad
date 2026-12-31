/* =====================================================================
   ui.js — ОТРИСОВКА. Каждый экран — функция, возвращающая HTML.
   Клики идут через атрибут data-act → словарь ACTIONS.
   ===================================================================== */
'use strict';

const $app = document.getElementById('app');
const $fx = document.getElementById('fx');
const UI = {
  modal: null, warnEnd: false,
  sel: null,          // телефон: выбранная карта (первое касание выбирает, второе играет)
  drop: null,         // режим сброса: Set выбранных карт или null
  seenHand: new Set(), lastTour: '',
  menu: { mode: 'base', style: 'coder', mods: {}, seed: '' },
};
const TYPE_NAMES = { IDEA: 'Идея', CODE: 'Код', DEBUG: 'Отладка', STATE: 'Состояние', CURSE: 'Проклятие' };
const RAR_NAMES = { c: 'обычная', u: 'необычная', r: 'редкая', x: '' };
const MEDAL_NAMES = { gold: 'Золото', silver: 'Серебро', bronze: 'Бронза' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* Телефон узнаём сами, а не через @media: в режиме Chrome «Версия для ПК»
   страница шириной 980px, и @media решает, что это компьютер. Тогда включаем
   мобильный вид и увеличиваем его (--z) до нормального размера. */
function detectDevice() {
  const root = document.documentElement, w = root.clientWidth, h = window.innerHeight;
  const touch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches);
  const small = Math.min(screen.width, screen.height), long = Math.max(w, h) / Math.min(w, h);
  const forced = touch && w > 860 && h > 500 && (small < 600 || long > 1.7);
  let z = 1;
  if (forced) {
    const side = small >= 320 && small < 600 ? small : 400;         // ширина телефона в обычном режиме
    z = Math.min(w, h) / (w < h ? side : Math.min(side, 380));
  }
  const phone = forced || w <= 860 || h <= 500;
  root.classList.toggle('phone', phone);
  root.classList.toggle('land', phone && w > h && h / z <= 500);
  root.style.setProperty('--z', z);
  document.body.style.zoom = z === 1 ? '' : z;
  return phone || touch;
}
const touchMode = detectDevice;
const clamp = v => Math.max(0, Math.min(100, v));
const signed = n => (n >= 0 ? '+' : '−') + Math.abs(n);

/* ================= Карта ================= */
function cardBase(id, up, short) {
  const d = CARDS[id], bits = [];
  if (d.hypothesis && short) bits.push(`Проверяет тег <b>#${d.tag}</b>.`);
  else if (d.hypothesis) {
    bits.push(`Гипотеза <b>#${d.tag}</b>. Верна: Tier +${d.tier + d.hit.tier + up}, прогресс +${Math.round(d.hit.progress * (1 + 0.25 * up))}. Мимо: тег исключён, прогресс +${Math.round(d.miss.progress * (1 + 0.25 * up))}.`);
  }
  if (d.tagBonus) bits.push(`Если раскрыт <b>#${d.tag}</b>: ещё +${d.tagBonus.tier} Tier и +${d.tagBonus.progress} прогресса.`);
  if (d.desc) bits.push(esc(d.desc));
  if (d.push) bits.push(`Следующее пропихивание: +${Math.round(d.push * 100)}% к шансу.`);
  if (d.exhaust) bits.push('<i>Раз за тур.</i>');
  return bits.join(' ');
}
function cardStats(id, up) {
  const d = CARDS[id], out = [];
  if (d.type === 'CURSE' || d.global || d.hypothesis) return '';
  if (d.tier !== undefined) out.push(`Tier +${d.tier + up}`);
  if (d.progress) out.push(`+${Math.round(d.progress * (1 + 0.25 * up))} прогр.`);
  if (d.bugs) out.push(`<span class="bad">+${d.bugs} баг</span>`);
  if (d.debug) out.push(`<span class="ok">−${d.debug >= 9 ? 'все' : d.debug + (d.type === 'DEBUG' ? up : 0)} баг</span>`);
  return out.join(' · ');
}
/* Награда «Улучшить»: что было и что станет */
function upgradeDiff(id, up) {
  const d = CARDS[id], rows = [], pr = (v, u) => '+' + Math.round(v * (1 + 0.25 * u));
  const row = (name, f) => rows.push(`<div>${name} ${f(up)} → <b class="ok">${f(up + 1)}</b></div>`);
  if (d.hypothesis) {
    row('Если верна: Tier', u => `+${d.tier + d.hit.tier + u}`);
    row('Прогресс', u => pr(d.hit.progress, u));
  } else {
    if (d.tier !== undefined) row('Tier', u => `+${d.tier + u}`);
    if (d.progress) row('Прогресс', u => pr(d.progress, u));
    if (d.tagBonus) row(`С #${d.tag}`, u => pr(d.progress + d.tagBonus.progress, u));
  }
  if (d.type === 'DEBUG') row('Убирает багов', u => d.debug + u);
  return rows.join('');
}
/* Предпросмотр «База + Карта = Tier» без спойлеров: нераскрытый тег показан как «если» */
function cardPreview(run, inst, task) {
  const d = CARDS[inst.id];
  if (d.global) return '';
  const base = computeBaseTier(run), now = computeCardImpact(run, inst, task);
  const line = (imp, label) => {
    const parts = [];
    if (d.tier !== undefined) parts.push(`${base}+${imp.tier}=<b>T${base + imp.tier}${d.gamble ? '…' + (base + imp.tier + d.gamble) : ''}</b>`);
    if (imp.progress || d.lose) parts.push(`${signed(imp.progress - (d.lose || 0))}`);
    if (imp.bugs) parts.push(`<span class="bad">+${imp.bugs} баг</span>`);
    if (imp.debug) parts.push(`<span class="ok">−${Math.min(imp.debug, 9)} баг</span>`);
    return `<div>${label ? `<em>${label}</em> ` : ''}${parts.join(' · ')}</div>`;
  };
  if (d.hypothesis && !now.known) {
    const out = task.excluded.includes(d.tag) || !task.suspects.includes(d.tag);
    return out ? line(now, 'точно мимо') : line(computeCardImpact(run, inst, task, true), 'если да') + line(now, 'если нет');
  }
  return line(now, '');
}
/* Одна строка для маленькой карты на телефоне */
function cardMini(run, inst, task) {
  const d = CARDS[inst.id];
  if (d.global) return d.type === 'CURSE' ? 'снять' : '';
  const now = computeCardImpact(run, inst, task), base = computeBaseTier(run), out = [];
  if (d.hypothesis && !now.known) {
    const dead = task.excluded.includes(d.tag) || !task.suspects.includes(d.tag);
    out.push(dead ? 'мимо' : `T${base + computeCardImpact(run, inst, task, true).tier}?`, `#${d.tag}`);
    return out.join(' ');
  }
  if (d.tier !== undefined) out.push(`<b>T${base + now.tier}</b>`);
  const p = now.progress - (d.lose || 0);
  if (p && !(d.type === 'DEBUG' && now.debug)) out.push(signed(p));
  if (now.debug) out.push(`<span class="ok">−${Math.min(9, now.debug)}б</span>`);
  if (now.bugs) out.push(`<span class="bad">+${now.bugs}б</span>`);
  if (d.push) out.push(`<span class="psh">п+${Math.round(d.push * 100)}%</span>`);
  return out.join(' ');
}
function cardHTML(inst, o = {}) {
  const d = CARDS[inst.id], up = inst.up || 0, run = Engine.run;
  const cost = o.play ? computeCardCost(run, inst) : d.cost;
  const why = o.play ? Engine.cantPlay(inst.uid) : null;
  const held = o.play ? run.tour.held[inst.uid] || 0 : 0;
  const attrs = o.act ? `data-act="${o.act}" data-v="${o.v !== undefined ? o.v : inst.uid}"` : 'disabled';
  return `<button class="card t-${d.type} ${why ? 'off' : ''} ${o.fresh ? 'fresh' : ''} ${o.cls || ''}" ${attrs} ${why ? `title="${why}"` : ''}>
    <span class="card-top"><span class="cost">${cost}</span><span class="ctype">${TYPE_NAMES[d.type]}</span>${o.key ? `<kbd>${o.key}</kbd>` : ''}</span>
    <span class="cname">${esc(d.name)}${up ? ` <sup>+${up}</sup>` : ''}</span>
    <span class="cdesc">${cardBase(inst.id, up, o.play)}</span>
    ${o.play ? `<span class="cmini">${cardMini(run, inst, Engine.task())}</span>` : ''}
    ${o.play ? `<span class="cprev">${cardPreview(run, inst, Engine.task())}${held && d.held ? `<div><em>в руке ходов: ${held}</em></div>` : ''}</span>`
             : o.diff ? `<span class="cprev">${upgradeDiff(inst.id, up)}</span>`
             : `<span class="cprev">${cardStats(inst.id, up)}${d.rar !== 'x' ? `<div class="rar r-${d.rar}">${RAR_NAMES[d.rar]}</div>` : ''}</span>`}
  </button>`;
}
const relic = id => `<button class="relic" data-act="modal" data-v="relics" aria-label="${esc(ARTIFACTS[id].name)}"><span class="ri">${ARTIFACTS[id].icon}</span><span class="rtip"><b>${esc(ARTIFACTS[id].name)}</b><br>${esc(ARTIFACTS[id].desc)}</span></button>`;

/* ================= Общая шапка ================= */
function header(timer) {
  const r = Engine.run, def = Engine.stageDef(), m = clamp(r.mental / r.maxMental * 100);
  return `<header class="top">
    <div class="brand"><b>DOI</b><span>${esc(def.name)}</span></div>
    ${timer || ''}
    <div class="stat s-mental" title="Менталка: упадёт до 0 — забег окончен"><label>Менталка</label><div class="mbar ${m < 30 ? 'low' : ''}"><i style="width:${m}%"></i><b>${r.mental}/${r.maxMental}</b></div></div>
    <div class="stat s-tier" title="Базовый Tier складывается с Tier карт"><label>Базовый Tier</label><label class="short">Tier</label><strong>${computeBaseTier(r)}</strong></div>
    <nav><button class="link" data-act="modal" data-v="deck">Колода (${r.deck.length})</button><button class="link" data-act="modal" data-v="ach">Достижения</button><button class="link" data-act="modal" data-v="help">Правила</button><button class="link" data-act="menu">Меню</button></nav>
    <button class="burger" data-act="modal" data-v="more" aria-label="Ещё">☰</button>
  </header>`;
}

/* ================= Меню ================= */
function screenMenu() {
  const m = UI.menu, best = Store.get(META.bestKey, 0);
  const opt = (dict, cur, act) => Object.entries(dict).map(([k, d]) =>
    `<button class="opt ${cur(k) ? 'on' : ''}" aria-pressed="${cur(k)}" data-act="${act}" data-v="${k}"><b>${esc(d.name)}</b><span>${esc(d.desc)}</span></button>`).join('');
  const got = Object.keys(ACHIEVEMENTS).filter(k => Engine.ach[k]).length, all = Object.keys(ACHIEVEMENTS).length;
  const openN = Object.keys(STYLES).filter(k => Engine.styleOpen(k)).length;
  const classes = Object.entries(STYLES).map(([k, d]) => Engine.styleOpen(k)
    ? `<button class="opt ${m.style === k ? 'on' : ''}" aria-pressed="${m.style === k}" data-act="style" data-v="${k}"><b>${esc(d.name)}</b><span>${esc(d.desc)}</span></button>`
    : `<div class="opt locked"><b>🔒 ${esc(d.name)}</b><span>${esc(d.desc)}</span><span class="how">Открыть: «${esc(ACHIEVEMENTS[d.unlock].name)}». ${esc(ACHIEVEMENTS[d.unlock].desc)}</span></div>`).join('');
  return `<main class="menu">
    <section class="intro"><h1>DOI</h1><p class="sub">${META.subtitle}</p>
      <p>Карточный рогалик про олимпиадное программирование. Соберите колоду алгоритмов на сборах, угадывайте теги, пишите код и решайте, когда рискнуть и нажать Submit.</p>
      <div class="row">${Engine.hasSave() ? '<button class="btn primary big" data-act="continue">Продолжить забег</button>' : ''}
      <button class="btn ${Engine.hasSave() ? '' : 'primary'} big" data-act="new">${UI.confirmNew ? 'Да, стереть и начать' : 'Новый забег'}</button><button class="btn big" data-act="modal" data-v="ach">Достижения ${got}/${all}</button><button class="btn big" data-act="modal" data-v="help">Как играть</button></div>
      ${UI.confirmNew ? '<p class="warnline">Сохранённый забег будет стёрт. Нажмите кнопку ещё раз, чтобы подтвердить.</p>' : ''}
      ${best ? `<p class="dim">Лучший рейтинг: <b>${best}</b></p>` : ''}
      ${accountLine()}
    </section>
    <section><h2>Режим</h2><div class="opts">${opt(DIFFICULTIES, k => m.mode === k, 'mode')}</div></section>
    <section><h2>Класс: открыто ${openN} из ${Object.keys(STYLES).length}</h2><div class="opts classes">${classes}</div></section>
    <section><h2>Модификаторы</h2><div class="opts">${opt(MODIFIERS, k => !!m.mods[k], 'mod')}</div>
      <label class="seed">Сид забега <input id="seed" inputmode="numeric" maxlength="10" placeholder="случайный" value="${esc(m.seed)}"></label></section>
    <section><div class="row"><button class="btn primary big" data-act="new">${UI.confirmNew ? 'Стереть сохранённый забег и начать новый?' : `Начать: ${DIFFICULTIES[m.mode].name}, ${STYLES[m.style].name}`}</button></div></section>
  </main>`;
}

/* ================= Аккаунт (логика в cloud.js) ================= */
function accountLine() {
  if (!Cloud.enabled) return '';
  return Cloud.user
    ? `<p class="acc">Аккаунт: <b>${esc(Cloud.user.name)}</b>, <span id="sync">${SYNC_TEXT[Cloud.status]}</span>. <button class="link" data-act="signOut">Выйти</button></p>`
    : `<p class="acc">Вы играете как гость: прогресс хранится только в этом браузере. <button class="link" data-act="modal" data-v="acc">Войти или создать аккаунт</button></p>`;
}
function accountHTML() {
  return `<div class="veil"><div class="modal acc-modal" role="dialog" aria-modal="true"><h2>Вход в аккаунт</h2>
    <p>Забег, достижения и рекорд будут храниться в облаке: начните на телефоне, продолжите на ноутбуке.</p>
    <button class="btn primary big" data-acc="google">Войти через Google</button>
    <form id="acc-form" novalidate><p class="dim">или по почте</p>
      <label>Почта<input id="acc-email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
      <label>Пароль<input id="acc-pass" type="password" autocomplete="current-password"></label>
      <div class="row"><button class="btn">Войти</button><button type="button" class="btn" data-acc="signup">Создать аккаунт</button><button type="button" class="link" data-acc="forgot">Забыли пароль?</button></div></form>
    <p id="acc-msg" role="status"></p>
    <div class="row"><button class="btn" data-act="close">Играть как гость</button></div></div></div>`;
}
function questionHTML(q) {
  return `<div class="veil"><div class="modal acc-modal" role="dialog" aria-modal="true"><h2>${esc(q.title)}</h2><p>${esc(q.text)}</p>
    <div class="opts">${q.options.map(([v, name, hint]) => `<button class="opt" data-act="answer" data-v="${v}"><b>${esc(name)}</b>${hint ? `<span>${esc(hint)}</span>` : ''}</button>`).join('')}</div></div></div>`;
}
/* Окно входа живёт мимо act(): перерисовка стёрла бы то, что игрок уже ввёл */
async function accountAction(kind) {
  const val = id => document.getElementById(id).value;
  const say = text => { const p = document.getElementById('acc-msg'); if (p) p.textContent = text; };
  say('Секунду…');
  try {
    await Cloud.signIn(kind, val('acc-email').trim(), val('acc-pass'));
    say(kind === 'forgot' ? 'Если аккаунт с такой почтой есть, на неё отправлена ссылка для нового пароля. Проверьте и «Спам».' : 'Готово, загружаю прогресс…');
  } catch (e) { say(Cloud.errorText(e)); }
}
Cloud.onStatus = () => { const p = document.getElementById('sync'); if (p) p.textContent = SYNC_TEXT[Cloud.status]; };
/* Данные сменило облако или вход. Если другим стал сам забег, выходим в меню: доску на глазах не подменяем */
Cloud.onData = (runChanged, note) => {
  if (runChanged) {
    if (note && UI.screen !== 'menu') Engine.fx.push({ type: 'thr', text: note });
    UI.screen = 'menu'; UI.modal = null; UI.drop = null; UI.sel = null; UI.confirmNew = false;
    if (!Engine.styleOpen(UI.menu.style)) UI.menu.style = 'coder';
  }
  render();
};

/* ================= Достижения ================= */
function achievementsHTML() {
  return Object.entries(ACHIEVEMENT_GROUPS).map(([g, title]) => {
    const list = Object.entries(ACHIEVEMENTS).filter(([, a]) => a.group === g);
    return `<h3>${title}: ${list.filter(([k]) => Engine.ach[k]).length} из ${list.length}</h3><div class="achs">${list.map(([k, a]) => {
      const cls = Object.values(STYLES).find(s => s.unlock === k), v = a.total ? Math.min(a.n, Engine.totalValue(a.total)) : 0;
      return `<div class="achv ${Engine.ach[k] ? 'got' : ''}"><b>${Engine.ach[k] ? '✓ ' : ''}${esc(a.name)}</b><span>${esc(a.desc)}</span>${a.total && !Engine.ach[k] ? `<span class="prog"><i style="width:${v / a.n * 100}%"></i></span><span>${v} / ${a.n}</span>` : ''}${cls ? `<span class="gift">Открывает класс «${esc(cls.name)}»</span>` : ''}</div>`;
    }).join('')}</div>`;
  }).join('');
}

/* ================= Подготовка к этапу ================= */
function careerPath() {
  const r = Engine.run;
  return `<ol class="path">${Engine.stages.map((s, i) => {
    const o = MAIN_OLYMPIADS[s.band], md = s.kind === 'official' && r.medals.find(m => m.id === s.olympiad);
    return `<li class="${s.kind} ${i < r.stageIdx ? 'done' : ''} ${i === r.stageIdx ? 'now' : ''} ${md ? 'm-' + md.medal : ''}" title="${esc(s.name)}">${s.kind === 'official' ? `<span>${esc(o.name.replace(/ олимпиада.*| \(IOI\)/, '').replace('Международная', 'IOI').replace('Отбор на IOI: ', 'Отбор: '))}</span>` : ''}</li>`;
  }).join('')}</ol>`;
}
function screenPrep() {
  const r = Engine.run, def = Engine.stageDef();
  let body;
  if (r.event) {
    const e = EVENTS[r.event.id];
    body = `<section class="panel narrow"><p class="kicker">Событие</p><h2>${esc(e.name)}</h2><p>${esc(e.text)}</p>
      ${r.event.result ? `<ul class="result">${r.event.result.map(x => `<li>${esc(x)}</li>`).join('')}</ul><button class="btn primary" data-act="closeEvent">Дальше</button>`
        : `<div class="opts two">${e.options.map((o, i) => `<button class="opt" data-act="event" data-v="${i}"><b>${esc(o.label)}</b><span>${esc(o.hint)}</span></button>`).join('')}</div>`}</section>`;
  } else {
    const info = `Tier сабтасков ${def.lo}–${def.hi} · туров: ${def.days} · ваш Базовый Tier ${computeBaseTier(r)}`;
    body = def.kind === 'training'
      ? `<section class="panel"><p class="kicker">Тренировка: проходного балла нет</p><h2>${esc(def.name)}</h2><p class="dim">${info}</p>
          <div class="opts">${Object.entries(TRAINING_FORMATS).map(([k, f]) => `<button class="opt" data-act="start" data-v="${k}"><b>${esc(f.name)}</b><span>${esc(f.desc)}</span></button>`).join('')}</div></section>`
      : `<section class="panel official"><p class="kicker">Официальная олимпиада</p><h2>${esc(def.name)}</h2><p class="dim">${info}</p>
          <p>Не наберёте проходной за все дни — забег окончен. Проход даёт бронзу и +1 Базовый Tier, порог навыка — серебро, порог артефакта — золото.</p>
          <button class="btn primary big" data-act="start" data-v="normal">Войти в зал</button></section>`;
  }
  return header() + `<main class="page">${careerPath()}${body}${relicRow()}</main>`;
}
const relicRow = () => Engine.run.artifacts.length ? `<section class="relics"><h3>Артефакты</h3><div>${Engine.run.artifacts.map(relic).join('')}</div></section>` : '';

/* ================= Тур ================= */
function thresholdBar() {
  const r = Engine.run, s = r.stage, total = Engine.totalScore(), max = s.tours.length * 300;
  const official = s.kind === 'official', hidden = Engine.thrHidden();
  const list = [['pass', 'pass', 'Проход'], ['skill', 'skill', 'Навык'], ['artifact', 'art', 'Артефакт']].filter(([k]) => k !== 'pass' || official);
  const hit = k => !hidden && total >= s.thr[k];                 // скрытый порог не отмечаем, даже если он пробит
  const mark = ([k, cls, name]) => `<div class="mark ${cls} ${hit(k) ? 'hit' : ''}" style="left:${s.thr[k] / max * 100}%"><i></i><span>${name} <b>${s.thr[k]}</b></span></div>`;
  return `<section class="thr ${hidden ? 'secret' : ''}"><div class="thr-score"><b>${total}</b><span>из ${max}${official ? ` · день ${s.day + 1}/${s.tours.length}` : ''}</span></div>
    <div class="thr-bar"><i style="width:${total / max * 100}%"></i>${hidden ? '' : list.map(mark).join('')}</div>
    <div class="thr-legend">${list.map(([k, cls, name]) => `<span class="${cls}">${hit(k) ? '✓ ' : ''}${name} <b>${Engine.thrLabel(k)}</b></span>`).join('')}</div></section>`;
}
function tagChips(task) {
  return task.suspects.map(t => {
    const c = task.revealed.includes(t) ? 'yes' : task.excluded.includes(t) ? 'no' : '';
    return `<span class="tag ${c}">#${t}${c ? '' : '?'}</span>`;
  }).join('');
}
/* Кнопка «Пихать» стоит прямо в строке сабтаска */
function pushButton(run, task, s) {
  const off = run.tour.focus < Engine.pushCost();
  return `<button class="push" data-act="push" ${off ? 'disabled' : ''} title="Клавиша P. Кода хватает, а Tier нет: можно попробовать запихать. Не зайдёт — TLE и урон Менталке">Пихать ${Math.round(pushChance(run, task, s) * 100)}% <small>${Engine.pushCost()} Ф<span class="lg">, −${failDamage(run, task, 'TLE')} при TLE</span></small></button>`;
}
function subRow(run, task, s, i) {
  const open = computeOpenTier(run, task), okT = s.tier <= open, okP = s.need <= task.progress;
  const p = s.ac ? 100 : clamp(task.progress / s.need * 100);
  const st = s.ac ? '<span class="v AC">AC</span>'
    : okT && okP ? `<span class="v ready">${s.last ? s.last + ', ещё раз' : '<span class="lg">готов к посылке</span><span class="sm">готов</span>'}</span>`
    : s === pushTarget(run, task) ? pushButton(run, task, s)
    : `<span class="v wait"><span class="lg">${[!okT ? `нужен Tier ${s.tier}` : '', !okP ? `ещё ${s.need - task.progress} кода` : ''].filter(Boolean).join(', ')}</span><span class="sm">${[!okT ? 'мало Tier' : '', !okP ? `ещё ${s.need - task.progress}` : ''].filter(Boolean).join(', ')}</span></span>`;
  return `<tr class="${s.ac ? 'ac' : okT && okP ? 'rdy' : ''}"><td>${i + 1}</td><td><span class="tier ${okT || s.ac ? 'open' : ''}">T${s.tier}</span></td><td class="num">${s.pts}</td>
    <td class="pb"><div class="bar"><i style="width:${p}%"></i></div><small>${s.ac ? s.need : Math.min(task.progress, s.need)}/${s.need}</small></td><td>${st}</td></tr>`;
}
function screenTour() {
  const r = Engine.run, t = r.tour, tasks = Engine.tasks(), task = Engine.task();
  const min = Math.round(META.contestMinutes * (1 - (t.turn - 1) / META.turnsPerTour));
  const clock = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  const ready = readySubs(r, task), chance = Math.round(failChance(r, task) * 100), solved = task.subs.every(s => s.ac);
  const readyPts = ready.reduce((a, s) => a + s.pts, 0);
  const key = r.stageIdx + ':' + r.stage.day;
  if (UI.lastTour !== key) { UI.lastTour = key; UI.seenHand = new Set(); }
  const touch = touchMode();
  if (!t.hand.includes(UI.sel) || !touch) UI.sel = null;
  const hand = t.hand.map((u, i) => cardHTML(cardOf(r, u), {
    play: true, act: UI.drop ? 'dropToggle' : touch ? 'select' : 'play', key: i < 9 ? i + 1 : (i === 9 ? 0 : ''),
    fresh: !UI.seenHand.has(u), cls: UI.drop ? (UI.drop.has(u) ? 'dropping' : '') : (UI.sel === u ? 'sel' : ''),
  })).join('');
  UI.seenHand = new Set(t.hand);
  const last = t.turn === META.turnsPerTour, tired = Engine.fatigue(), full = t.hand.length >= handLimit(r);
  const dots = Array.from({ length: Math.max(META.focusPerTurn, t.focus) }, (_, i) => `<i class="${i < t.focus ? 'on' : ''}"></i>`).join('');
  const thinkOff = t.focus < Engine.thinkCost() || t.hand.length >= handLimit(r) || !(t.draw.length + t.discard.length);

  return header(`<div class="clock ${t.turn >= 8 ? 'late' : ''}"><b>${clock}</b><span>ход ${t.turn}/${META.turnsPerTour}</span></div>`) + `
  ${thresholdBar()}
  <main class="arena">
    <section class="work">
      <div class="tabs" role="tablist">${tasks.map((x, i) => `<button role="tab" aria-selected="${i === t.active}" class="tab ${i === t.active ? 'on' : ''}" data-act="tab" data-v="${i}">
        <b>Task ${'ABC'[i]}</b><span class="pts ${taskScore(x) === 100 ? 'full' : ''}">${taskScore(x)}/100</span>${readySubs(r, x).length ? '<span class="dot" title="Есть что сдать"></span>' : ''}</button>`).join('')}</div>
      <div class="stmt">
        <div class="stmt-head"><h2>${esc(task.name)}</h2>${task.coffin ? '<span class="badge coffin">гроб</span>' : ''}${task.boss ? `<span class="badge boss">${BOSS_PASSIVES[task.boss].name}</span>` : ''}</div>
        <p class="legend">${esc(task.text)}</p>
        ${task.boss ? `<p class="bossline">${BOSS_PASSIVES[task.boss].desc}</p>` : ''}
        <div class="meta"><div class="tags"><span class="lbl">Тегов: ${task.tags.length}. Подозреваемые:</span>${tagChips(task)}</div>
        <div class="state"><span>Открыт <b class="tier open">T${computeOpenTier(r, task)}</b></span><span>Код <b>${task.progress}</b></span>
          <span class="${task.bugs ? 'bad' : ''}">Багов <b>${task.bugs}</b></span>${task.shield ? '<span class="ok">защита от WA</span>' : ''}${task.push ? `<span class="psh">пихать +${Math.round(task.push * 100)}%</span>` : ''}${task.noBugs ? `<span class="ok">без багов: ещё ${task.noBugs} CODE</span>` : ''}</div></div>
      </div>
      <table class="subs"><thead><tr><th>#</th><th>Tier</th><th class="num">Баллы</th><th>Код</th><th>Статус</th></tr></thead><tbody>${task.subs.map((s, i) => subRow(r, task, s, i)).join('')}</tbody></table>
    </section>
    <aside class="side">
      ${r.artifacts.length ? `<div class="relics">${r.artifacts.map(relic).join('')}</div>` : ''}
      <div class="log" id="log"><h3>Лог тестирующей системы</h3>${r.log.slice().reverse().map(l => `<div class="${l.cls}"><time>${l.t}</time>${esc(l.text)}</div>`).join('')}</div>
    </aside>
  </main>
  <footer class="dock">
    ${UI.sel !== null ? selectedCard() : ''}
    <div class="actions">
      <div class="focus" title="Фокус"><label>Фокус</label><span class="dots">${dots}</span><b>${t.focus}</b></div>
      ${UI.drop ? `<p class="drop-hint">Выберите карты для сброса, это бесплатно.<span class="lg"> Они вернутся с перетасовкой колоды.</span> Проклятия так не убрать.</p>
        <button class="btn b-drop" data-act="dropOk" ${UI.drop.size ? '' : 'disabled'}><span class="lg">Сбросить</span><span class="sm">Сброс</span>: ${UI.drop.size}</button><button class="btn" data-act="dropMode">Отмена</button>`
      : `<button class="btn" data-act="type" ${t.focus < 1 || solved ? 'disabled' : ''} title="Клавиша Q"><span class="lg">Набрать код</span><span class="sm">Код</span> <small>1 Ф · +${typeCodePower(r, task)}</small></button>
      <button class="btn" data-act="think" ${thinkOff ? 'disabled' : ''} title="Клавиша W. Каждый следующий раз за ход дороже"><span class="lg">Подумать</span><span class="sm">Думать</span> <small>${full ? 'рука полна' : `${Engine.thinkCost()} Ф · карта`}</small></button>
      <button class="btn submit ${ready.length ? (chance ? 'risky' : 'safe') : ''}" data-act="submit" ${ready.length ? '' : 'disabled'} title="Клавиша S"><span class="lg">Submit Solution</span><span class="sm">Submit</span> <small>${ready.length ? `+${readyPts} · ${chance ? `<span class="lg">провал </span>${chance}%, −${failDamage(r, task, 'WA')}` : '<span class="lg">без риска</span><span class="sm">0%</span>'}` : '<span class="lg">нечего сдавать</span><span class="sm">пусто</span>'}</small></button>
      <button class="btn b-dropmode ${full ? 'warn' : ''}" data-act="dropMode" ${t.hand.length ? '' : 'disabled'} title="Клавиша D"><span class="lg">Сбросить карты</span><span class="sm">Сброс</span> <small>рука ${t.hand.length}/${handLimit(r)}</small></button>
      <span class="piles">Колода ${t.draw.length} · сброс ${t.discard.length}</span>
      <button class="btn primary end" data-act="end" title="Клавиша E">${UI.warnEnd ? '<span class="lg">Всё равно закончить?</span><span class="sm">Точно?</span>' : last ? '<span class="lg">Закончить тур</span><span class="sm">Финиш</span>' : '<span class="lg">Конец хода</span><span class="sm">Ход</span>'} <small>${UI.warnEnd ? `<span class="lg">не сдано: </span>${Engine.unsentTasks().map(x => 'ABC'[tasks.indexOf(x)]).join(', ')}` : tired ? `<span class="lg">усталость </span>−${tired}<span class="sm"> мент.</span>` : full ? 'рука полна' : '+1 карта'}</small></button>`}
    </div>
    <div class="hand ${t.hand.length > 8 ? 'many' : ''}">${hand || '<p class="dim">Рука пуста. Наберите код вручную или подумайте.</p>'}</div>
  </footer>`;
}

/* Телефон: подробности выбранной карты над рукой */
function selectedCard() {
  const r = Engine.run, inst = cardOf(r, UI.sel), d = CARDS[inst.id], why = Engine.cantPlay(inst.uid);
  return `<div class="sheet t-${d.type}">
    <div class="sheet-text"><b>${esc(d.name)}${inst.up ? ` +${inst.up}` : ''}</b> <span class="dim">${TYPE_NAMES[d.type]}, ${computeCardCost(r, inst)} Ф</span>
      <p>${cardBase(inst.id, inst.up || 0, true)}</p><div class="sheet-prev">${cardPreview(r, inst, Engine.task())}</div>${why ? `<p class="bad">${why}</p>` : ''}</div>
    <div class="sheet-btns"><button class="btn primary" data-act="play" data-v="${inst.uid}" ${why ? 'disabled' : ''}>${d.type === 'CURSE' ? 'Снять' : 'Сыграть'}</button>
      ${d.type === 'CURSE' ? '' : `<button class="btn" data-act="dropOne" data-v="${inst.uid}">Сбросить</button>`}<button class="btn" data-act="select" data-v="">Закрыть</button></div></div>`;
}

/* ================= Перерыв между днями ================= */
function screenBetween() {
  const r = Engine.run, s = r.stage, sum = s.scores.reduce((a, b) => a + b, 0), hidden = Engine.thrHidden(), left = s.thr.pass - sum;
  return header() + `<main class="page"><section class="panel"><p class="kicker">Вечер после дня ${s.day + 1} из ${s.tours.length}</p>
    <h2>${s.scores[s.scores.length - 1]} баллов за день, всего ${sum}</h2>
    <p>${hidden ? `Проходной: ${Engine.thrLabel('pass')}.` : left > 0 ? `До проходного (${s.thr.pass}) не хватает ${left}.` : `Проходной (${s.thr.pass}) уже набран.`} Навык: ${Engine.thrLabel('skill')}, артефакт: ${Engine.thrLabel('artifact')}.</p>
    <div class="opts">
      <button class="opt" data-act="break" data-v="sleep"><b>Выспаться</b><span>+${META.sleepHeal} Менталки</span></button>
      <button class="opt" data-act="break" data-v="review"><b>Разбор полётов</b><span>Убрать проклятие или лишнюю карту из колоды</span></button>
      <button class="opt" data-act="break" data-v="templates"><b>Повторить шаблоны</b><span>+1 Фокус на первом ходу следующего дня</span></button>
    </div></section></main>`;
}

/* ================= Таблица результатов ================= */
function standingsTable(rows, days) {
  const cell = v => `<td class="c-task num ${v === 100 ? 's-full' : v ? 's-part' : 's-zero'}">${v}</td>`;
  const daySum = (p, d) => p.slice(d * 3, d * 3 + 3).reduce((a, b) => a + b, 0);
  const D = Array.from({ length: days }, (_, d) => d);
  return `<table class="stand"><thead><tr><th class="num">№</th><th>Участник</th>${D.map(d => ['A', 'B', 'C'].map(x => `<th class="c-task num">${days > 1 ? d + 1 : ''}${x}</th>`).join('')).join('')}${days > 1 ? D.map(d => `<th class="c-day num">День ${d + 1}</th>`).join('') : ''}<th class="num">Всего</th></tr></thead>
    <tbody>${rows.map(r => r === null ? `<tr class="gap"><td colspan="99">…</td></tr>` : `<tr class="${r.me ? 'me' : ''}"><td class="num">${r.r}</td><td class="who"><span class="medal ${r.m || 'none'}"></span><b>${esc(r.n)}</b> <small>${esc(r.o)}</small></td>${r.p.map(cell).join('')}${days > 1 ? D.map(d => `<td class="c-day num">${daySum(r.p, d)}</td>`).join('') : ''}<td class="num total">${r.t}</td></tr>`).join('')}</tbody></table>`;
}
/* Кратко: тройка лидеров и соседи игрока */
function standingsShort() {
  const s = Engine.run.standings;
  if (!s) return '';
  const me = s.rows.findIndex(r => r.me), keep = new Set([0, 1, 2, me - 1, me, me + 1].filter(i => i >= 0 && i < s.rows.length));
  const list = [];
  [...keep].sort((a, b) => a - b).forEach((i, k, arr) => { if (k && i - arr[k - 1] > 1) list.push(null); list.push(s.rows[i]); });
  return `<h3>Результаты: вы на ${s.place}-м месте из ${s.size}</h3>${standingsTable(list, s.days)}<button class="btn" data-act="modal" data-v="standings">Вся таблица</button>`;
}

/* ================= Награды ================= */
function screenReward() {
  const r = Engine.run, w = r.reward, skill = w.total >= w.thr.skill, art = w.total >= w.thr.artifact;
  const canSkill = w.skillPicks > 0, pending = canSkill || !w.artifactDone;
  const line = (ok, name, v) => `<li class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '✕'} ${name}: ${v}</li>`;
  const free = k => canSkill && !w.used.includes(k);
  return header() + `<main class="page"><section class="panel">
    <p class="kicker">${esc(Engine.stageDef().name)}</p>
    <h2>${w.medal ? `<span class="medal ${w.medal}"></span>${MEDAL_NAMES[w.medal]}: ` : ''}${w.total} баллов</h2>
    ${w.scores.length > 1 ? `<p class="dim">По дням: ${w.scores.join(' + ')}</p>` : ''}
    <ul class="thrlist">${w.official ? line(true, 'Проход', w.thr.pass) : ''}${line(skill, 'Навык', w.thr.skill)}${line(art, 'Артефакт', w.thr.artifact)}</ul>
    ${w.official ? `<p>За проход олимпиады: +1 Базовый Tier.</p>${standingsShort()}` : ''}
    ${!skill ? '<p>В этот раз без наград. Следующий комплект может лечь лучше.</p>' : ''}
    ${canSkill ? `<h3>Награда за навык${w.skillPicks > 1 ? `: выберите ${w.skillPicks} разного вида` : ': выберите одну'}</h3>` : ''}
    ${free('tier') ? `<button class="opt wide" data-act="skillTier" ${r.tierCooldown ? 'disabled' : ''}><b>+1 Базовый Tier</b><span>${r.tierCooldown ? `Знания укладываются: станет доступно через этапов: ${r.tierCooldown}` : `Было ${r.base}, станет ${r.base + 1}. Потом ${META.tierCooldown} этапа недоступно.`}</span></button>` : ''}
    ${free('card') ? `<h4>Добавить карту в колоду</h4><div class="cards">${w.cards.map(id => cardHTML({ id, up: 0 }, { act: 'skillCard', v: id })).join('')}</div>` : ''}
    ${free('upgrade') && w.upgrades.length ? `<h4>Улучшить одну из этих карт</h4><div class="cards">${w.upgrades.map(u => cardHTML(cardOf(r, u), { act: 'skillUp', diff: true })).join('')}</div>` : ''}
    ${!w.artifactDone ? `<h3>Артефакт: выберите один</h3><div class="opts two">${w.artifacts.map(a => `<button class="opt" data-act="artifact" data-v="${a}"><b>${ARTIFACTS[a].icon} ${esc(ARTIFACTS[a].name)}</b><span>${esc(ARTIFACTS[a].desc)}</span></button>`).join('')}</div>` : ''}
    <div class="row"><button class="btn ${pending ? '' : 'primary'} big" data-act="nextStage">${pending ? 'Пропустить оставшееся' : 'Дальше'}</button></div>
  </section>${relicRow()}</main>`;
}

/* ================= Финал ================= */
function screenEnd() {
  const r = Engine.run, win = r.screen === 'victory', s = r.stats;
  const rows = [['Рейтинг', r.final + (r.record ? ' (рекорд)' : '')], ['Этап', `${r.stageIdx + 1} из ${Engine.stages.length}`], ['Баллов всего', s.score], ['Лучший тур', s.best], ['Сабтасков сдано', s.ac],
    ['Провалов Submit', s.fails], ['Гипотез верно / мимо', `${s.hits} / ${s.misses}`], ['Базовый Tier', computeBaseTier(r)], ['Карт в колоде', r.deck.length], ['Сид', r.seed]];
  return `<main class="page end"><section class="panel narrow ${win ? 'win' : ''}">
    <p class="kicker">${DIFFICULTIES[r.mode].name} · ${STYLES[r.style].name}</p><h1>${win ? 'Вы на пьедестале!' : 'Забег окончен'}</h1><p>${esc(r.reason)}</p>
    ${r.medals.length ? `<div class="medals">${r.medals.map(m => `<div><span class="medal ${m.medal}"></span>${esc(MAIN_OLYMPIADS.find(o => o.id === m.id).name)}${m.place ? `, ${m.place}-е место из ${m.size}` : ''}</div>`).join('')}</div>` : ''}
    ${r.standings && Engine.stageDef().kind === 'official' && r.standings.title === Engine.stageDef().name ? standingsShort() : ''}
    <table class="stats">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
    ${r.artifacts.length ? `<div class="relics">${r.artifacts.map(relic).join('')}</div>` : ''}
    <div class="row"><button class="btn primary big" data-act="menu">В меню</button></div></section></main>`;
}

/* ================= Модальные окна ================= */
function modalHTML() {
  const r = Engine.run;
  if (Cloud.question) return questionHTML(Cloud.question);
  if (UI.modal === 'acc') return accountHTML();
  if (r && r.pick && UI.screen !== 'menu') {
    const discard = r.pick.kind === 'discard';
    return `<div class="veil"><div class="modal" role="dialog" aria-modal="true"><h2>${discard ? 'Какую карту сбросить?' : 'Какую карту убрать из колоды навсегда?'}</h2>
      <div class="cards">${Engine.pickList().map(c => cardHTML(c, { act: 'pick' })).join('')}</div>${discard ? '' : '<div class="row"><button class="btn" data-act="pickSkip">Ничего не убирать</button></div>'}</div></div>`;
  }
  if (UI.modal === 'deck' && r) {
    const order = Object.keys(TYPE_NAMES);
    const list = r.deck.slice().sort((a, b) => order.indexOf(CARDS[a.id].type) - order.indexOf(CARDS[b.id].type) || a.id.localeCompare(b.id));
    return `<div class="veil" data-act="close"><div class="modal" role="dialog" aria-modal="true"><h2>Колода: ${r.deck.length}</h2><div class="cards">${list.map(c => cardHTML(c)).join('')}</div><div class="row"><button class="btn primary" data-act="close">Закрыть</button></div></div></div>`;
  }
  const box = (title, body) => `<div class="veil" data-act="close"><div class="modal" role="dialog" aria-modal="true"><h2>${title}</h2>${body}<div class="row"><button class="btn primary" data-act="close">Закрыть</button></div></div></div>`;
  if (UI.modal === 'ach') return box(`Достижения: ${Object.keys(ACHIEVEMENTS).filter(k => Engine.ach[k]).length} из ${Object.keys(ACHIEVEMENTS).length}`, achievementsHTML());
  if (UI.modal === 'standings' && r && r.standings) return box(`${esc(r.standings.title)}: результаты`, standingsTable(r.standings.rows, r.standings.days) + '<p class="dim">Все соперники вымышлены.</p>');
  if (UI.modal === 'relics' && r) return box('Артефакты', `<div class="relic-list">${r.artifacts.map(a => `<div><span>${ARTIFACTS[a].icon}</span><p><b>${esc(ARTIFACTS[a].name)}</b><br>${esc(ARTIFACTS[a].desc)}</p></div>`).join('')}</div>`);
  if (UI.modal === 'more' && r) {
    const b = (act, v, t) => `<button class="btn big" data-act="${act}" data-v="${v}">${t}</button>`;
    return box(esc(Engine.stageDef().name), `<div class="more">${b('modal', 'deck', `Колода (${r.deck.length})`)}${r.artifacts.length ? b('modal', 'relics', `Артефакты (${r.artifacts.length})`) : ''}${r.standings ? b('modal', 'standings', 'Последняя таблица результатов') : ''}${b('modal', 'ach', 'Достижения')}${b('modal', 'help', 'Правила')}${b('menu', '', 'Сохранить и выйти в меню')}</div>`);
  }
  if (UI.modal === 'help') {
    return `<div class="veil" data-act="close"><div class="modal help" role="dialog" aria-modal="true"><h2>Как играть</h2>
      <p><b>Цель.</b> Пройти цепочку олимпиад. Перед каждой — ${META.trainingsPerOlympiad} тренировки без проходного: на них вы усиливаете колоду.</p>
      <p><b>Сабтаск сдаётся</b>, когда выполнены два условия: открытый Tier не ниже Tier сабтаска и набрано достаточно кода. После этого нажмите Submit: одна посылка сдаёт все готовые сабтаски сразу. Несданное в конце тура сгорает.</p>
      <p><b>Tier</b> = Базовый Tier + Tier лучшей карты, сыгранной на задаче. <b>Код</b> накапливается от всех карт.</p>
      <p><b>Теги.</b> Под условием видны подозреваемые теги, среди них спрятаны все настоящие. Гипотеза раскрывает или исключает тег; если лишних не осталось, теги вычисляются сами. Раскрытый тег усиливает алгоритмы с этим тегом.</p>
      <p><b>Баги.</b> Каждый баг — ${META.bugChance * 100}% провала посылки. Провал бьёт по Менталке, зато находит один баг.</p>
      <p><b>Пихать.</b> Если кода на сабтаск хватает, а Tier нет, можно рискнуть за 1 Фокус. Шанс: ${META.pushChance.slice(1).map((c, i) => `${Math.round(c * 100)}% при нехватке ${i + 1}`).join(', ')}. Баги его снижают, некоторые карты повышают. Не зашло — TLE и урон Менталке.</p>
      <p><b>Ход.</b> ${META.focusPerTurn} Фокуса, рука не сбрасывается, каждый ход +1 карта. Первый AC на задаче тоже даёт карту. Без карт можно набирать код и думать. С 5-го хода копится усталость.</p>
      <p><b>Рука</b> вмещает ${META.handLimit} карт. Лишнее сбрасывайте кнопкой «Сбросить карты»: это бесплатно, карты вернутся, когда колода перетасуется. Проклятия снимаются только за 1 Фокус.</p>
      <p><b>Классы</b> открываются за достижения, их список есть в меню.</p>
      <p><b>Пороги.</b> Навык даёт выбор улучшения, артефакт — реликвию. Они считаются от сложности выпавшего комплекта.</p>
      <p><b>На телефоне</b> первое касание карты показывает подробности, второе играет её.</p>
      <p><b>Клавиши.</b> 1–9 — карта, A / B / C — задача, Q — набрать код, W — подумать, D — сброс карт, P — пихать, S — Submit, E — конец хода.</p>
      <div class="row"><button class="btn primary" data-act="close">Понятно</button></div></div></div>`;
  }
  return '';
}

/* ================= Рендер и анимации ================= */
const SCREENS = { menu: screenMenu, prep: screenPrep, tour: screenTour, between_tours: screenBetween, stage_reward: screenReward, gameover: screenEnd, victory: screenEnd };
UI.screen = 'menu';
let lastScreen = '', lastModal = null;
function render() {
  const name = UI.screen === 'menu' ? 'menu' : Engine.run.screen;
  const hand = document.querySelector('.hand'), sx = hand ? hand.scrollLeft : 0, ar = document.querySelector('.arena'), ay = ar ? ar.scrollTop : 0, mod = document.querySelector('.modal'), my = mod ? mod.scrollTop : 0;
  $app.className = 's-' + name;
  $app.innerHTML = SCREENS[name]() + modalHTML();
  const h2 = document.querySelector('.hand'); if (h2) h2.scrollLeft = sx;
  const a2 = document.querySelector('.arena'); if (a2) a2.scrollTop = UI.keepScroll === false ? 0 : ay;
  UI.keepScroll = true;
  const m2 = document.querySelector('.modal'); if (m2 && UI.modal === lastModal) m2.scrollTop = my;
  lastModal = UI.modal;
  if (lastScreen !== name) { window.scrollTo(0, 0); bannerQueue = []; }   // баннеры прошлого экрана не догоняют игрока
  lastScreen = name;
  playFx();
}
let bannerQueue = [], bannerBusy = false;
function playFx() {
  for (const f of Engine.fx.splice(0)) {
    if (f.type === 'confetti') confetti();
    else bannerQueue.push(f);
  }
  bannerQueue = bannerQueue.slice(-5);
  if (!bannerBusy) nextBanner();
}
function nextBanner() {
  const f = bannerQueue.shift();
  if (!f) { bannerBusy = false; return; }
  bannerBusy = true;
  const el = document.createElement('div');
  el.className = 'banner b-' + f.type;
  if (f.type === 'medal') el.innerHTML = `<span class="medal big ${f.medal}"></span>${MEDAL_NAMES[f.medal]}!`;
  else el.textContent = f.text;
  $fx.appendChild(el);
  setTimeout(() => { el.remove(); nextBanner(); }, f.type === 'medal' || f.type === 'ach' ? 1600 : 1000);
}
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#2a7ab8', '#2e8b57', '#e0a100', '#c8453b', '#7a5bb5'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 5]};animation-delay:${Math.random() * 0.5}s;animation-duration:${1.6 + Math.random() * 1.2}s;--dx:${Math.random() * 160 - 80}px;--r:${Math.random() * 900 - 450}deg`;
    box.appendChild(p);
  }
  $fx.appendChild(box);
  setTimeout(() => box.remove(), 3400);
}

/* ================= Действия ================= */
const ACTIONS = {
  mode: v => { UI.menu.mode = v; }, style: v => { UI.menu.style = v; }, mod: v => { UI.menu.mods[v] = !UI.menu.mods[v]; },
  new: () => {
    if (Engine.hasSave() && !UI.confirmNew) { UI.confirmNew = true; return; }
    UI.confirmNew = false;
    const m = UI.menu;
    Engine.newRun({ mode: m.mode, style: m.style, mods: { ...m.mods }, seed: m.seed ? parseInt(m.seed, 10) : undefined });
    UI.screen = 'run'; UI.lastTour = '';
  },
  continue: () => { if (Engine.load()) { UI.screen = 'run'; UI.confirmNew = false; UI.lastTour = ''; } },
  menu: () => { Engine.save(); UI.screen = 'menu'; UI.modal = null; Cloud.sync(); },
  modal: v => { UI.modal = v; if (v === 'acc') Cloud.sdk().catch(() => {}); }, close: () => { UI.modal = null; },   // Firebase грузим заранее: иначе браузер заблокирует окно Google
  answer: v => Cloud.question.done(v), signOut: () => { Cloud.signOut(); },
  event: v => Engine.resolveEvent(+v), closeEvent: () => Engine.closeEvent(), start: v => Engine.startStage(v),
  tab: v => { UI.keepScroll = false; Engine.setActive(+v); }, play: v => { UI.sel = null; Engine.playCard(+v); },
  select: v => {
    if (v === '') { UI.sel = null; return; }
    if (UI.sel === +v && !Engine.cantPlay(+v)) { UI.sel = null; Engine.playCard(+v); } else UI.sel = +v;
  },
  dropMode: () => { UI.sel = null; UI.drop = UI.drop ? null : new Set(); },
  dropToggle: v => { const u = +v; if (CARDS[cardOf(Engine.run, u).id].type === 'CURSE') return; UI.drop.has(u) ? UI.drop.delete(u) : UI.drop.add(u); },
  dropOk: () => { Engine.discard([...UI.drop]); UI.drop = null; }, dropOne: v => { UI.sel = null; Engine.discard([+v]); },
  type: () => Engine.typeCode(), think: () => Engine.think(), submit: () => Engine.submit(), push: () => Engine.push(),
  end: () => {
    if (Engine.unsentTasks().length && Engine.run.tour.turn === META.turnsPerTour && !UI.warnEnd) { UI.warnEnd = true; return 'keep'; }
    Engine.endTurn();
  },
  pick: v => Engine.resolvePick(+v), pickSkip: () => Engine.resolvePick(null), break: v => Engine.breakAction(v),
  skillTier: () => Engine.takeSkill('tier'), skillCard: v => Engine.takeSkill('card', v), skillUp: v => Engine.takeSkill('upgrade', +v),
  artifact: v => Engine.takeArtifact(v), nextStage: () => { if (Engine.run.screen === 'stage_reward') Engine.nextStage(); },
};
function act(name, v) {
  const res = ACTIONS[name](v);
  if (res !== 'keep') UI.warnEnd = false;
  if (name !== 'new') UI.confirmNew = false;
  if (['end', 'menu'].includes(name)) { UI.drop = null; UI.sel = null; }
  render();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  if (b.classList.contains('veil') && e.target !== b) return;
  act(b.dataset.act, b.dataset.v);
});
document.addEventListener('click', e => { const b = e.target.closest('[data-acc]'); if (b) accountAction(b.dataset.acc); });
document.addEventListener('submit', e => { e.preventDefault(); accountAction('login'); });
document.addEventListener('input', e => { if (e.target.id === 'seed') { e.target.value = e.target.value.replace(/\D/g, ''); UI.menu.seed = e.target.value; } });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && UI.modal) { act('close'); return; }
  if (e.key === 'Escape' && UI.drop) { act('dropMode'); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || UI.screen === 'menu' || UI.modal || Cloud.question || !Engine.run || Engine.run.screen !== 'tour' || Engine.run.pick) return;
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit) { const u = Engine.run.tour.hand[(+digit[1] + 9) % 10]; if (u !== undefined) act(UI.drop ? 'dropToggle' : 'play', u); return; }
  const map = { KeyA: ['tab', 0], KeyB: ['tab', 1], KeyC: ['tab', 2], KeyQ: ['type'], KeyW: ['think'], KeyS: ['submit'], KeyE: ['end'], KeyD: ['dropMode'], KeyP: ['push'] }[e.code];
  if (map && (!UI.drop || ['dropMode', 'tab'].includes(map[0]))) act(map[0], map[1]);
});
detectDevice();
render();
/* Поворот телефона или смена размера окна */
let wasTouch = touchMode();
window.addEventListener('resize', () => { const now = detectDevice(); if (now !== wasTouch) { wasTouch = now; render(); } });
