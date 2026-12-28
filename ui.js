/* =====================================================================
   ui.js — ОТРИСОВКА. Каждый экран — функция, возвращающая HTML.
   Клики идут через атрибут data-act → словарь ACTIONS.
   ===================================================================== */
'use strict';

const $app = document.getElementById('app');
const $fx = document.getElementById('fx');
const UI = {
  modal: null, warnEnd: false, seenHand: new Set(), lastTour: '',
  menu: { mode: 'base', style: 'coder', mods: {}, seed: '' },
};
const TYPE_NAMES = { IDEA: 'Идея', CODE: 'Код', DEBUG: 'Отладка', STATE: 'Состояние', CURSE: 'Проклятие' };
const RAR_NAMES = { c: 'обычная', u: 'необычная', r: 'редкая', x: '' };
const MEDAL_NAMES = { gold: 'Золото', silver: 'Серебро', bronze: 'Бронза' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
  if (d.exhaust) bits.push('<i>Раз за тур.</i>');
  return bits.join(' ');
}
function cardStats(id, up) {
  const d = CARDS[id], out = [];
  if (d.type === 'CURSE' || d.global || d.hypothesis) return '';
  if (d.tier !== undefined) out.push(`Tier +${d.tier + up}`);
  if (d.progress) out.push(`+${Math.round(d.progress * (1 + 0.25 * up))} прогр.`);
  if (d.bugs) out.push(`<span class="bad">+${d.bugs} баг</span>`);
  return out.join(' · ');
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
function cardHTML(inst, o = {}) {
  const d = CARDS[inst.id], up = inst.up || 0, run = Engine.run;
  const cost = o.play ? computeCardCost(run, inst) : d.cost;
  const why = o.play ? Engine.cantPlay(inst.uid) : null;
  const held = o.play ? run.tour.held[inst.uid] || 0 : 0;
  const attrs = o.act ? `data-act="${o.act}" data-v="${o.v !== undefined ? o.v : inst.uid}"` : 'disabled';
  return `<button class="card t-${d.type} ${why ? 'off' : ''} ${o.fresh ? 'fresh' : ''}" ${attrs} ${why ? `title="${why}"` : ''}>
    <span class="card-top"><span class="cost">${cost}</span><span class="ctype">${TYPE_NAMES[d.type]}</span>${o.key ? `<kbd>${o.key}</kbd>` : ''}</span>
    <span class="cname">${esc(d.name)}${up ? ` <sup>+${up}</sup>` : ''}</span>
    <span class="cdesc">${cardBase(inst.id, up, o.play)}</span>
    ${o.play ? `<span class="cprev">${cardPreview(run, inst, Engine.task())}${held && d.held ? `<div><em>в руке ходов: ${held}</em></div>` : ''}</span>`
             : `<span class="cprev">${cardStats(inst.id, up)}${d.rar !== 'x' ? `<div class="rar r-${d.rar}">${RAR_NAMES[d.rar]}</div>` : ''}</span>`}
  </button>`;
}
const relic = id => `<span class="relic" tabindex="0"><span class="ri">${ARTIFACTS[id].icon}</span><span class="rtip"><b>${esc(ARTIFACTS[id].name)}</b><br>${esc(ARTIFACTS[id].desc)}</span></span>`;

/* ================= Общая шапка ================= */
function header(timer) {
  const r = Engine.run, def = Engine.stageDef(), m = clamp(r.mental / r.maxMental * 100);
  return `<header class="top">
    <div class="brand"><b>DOI</b><span>${esc(def.name)}</span></div>
    ${timer || ''}
    <div class="stat" title="Менталка: упадёт до 0 — забег окончен"><label>Менталка</label><div class="mbar ${m < 30 ? 'low' : ''}"><i style="width:${m}%"></i><b>${r.mental}/${r.maxMental}</b></div></div>
    <div class="stat" title="Базовый Tier складывается с Tier карт"><label>Базовый Tier</label><strong>${computeBaseTier(r)}</strong></div>
    <nav><button class="link" data-act="modal" data-v="deck">Колода (${r.deck.length})</button><button class="link" data-act="modal" data-v="help">Правила</button><button class="link" data-act="menu">Меню</button></nav>
  </header>`;
}

/* ================= Меню ================= */
function screenMenu() {
  const m = UI.menu, best = Store.get(META.bestKey, 0);
  const opt = (dict, cur, act) => Object.entries(dict).map(([k, d]) =>
    `<button class="opt ${cur(k) ? 'on' : ''}" aria-pressed="${cur(k)}" data-act="${act}" data-v="${k}"><b>${esc(d.name)}</b><span>${esc(d.desc)}</span></button>`).join('');
  const got = Object.keys(ACHIEVEMENTS).filter(k => Engine.ach[k]).length;
  return `<main class="menu">
    <section class="intro"><h1>DOI</h1><p class="sub">${META.subtitle}</p>
      <p>Карточный рогалик про олимпиадное программирование. Соберите колоду алгоритмов на сборах, угадывайте теги, пишите код и решайте, когда рискнуть и нажать Submit.</p>
      <div class="row">${Engine.hasSave() ? '<button class="btn primary big" data-act="continue">Продолжить забег</button>' : ''}
      <button class="btn ${Engine.hasSave() ? '' : 'primary'} big" data-act="new">Новый забег</button><button class="btn big" data-act="modal" data-v="help">Как играть</button></div>
      ${UI.confirmNew ? '<p class="warnline">Сохранённый забег будет стёрт. Нажмите «Новый забег» ещё раз, чтобы подтвердить.</p>' : ''}
      ${best ? `<p class="dim">Лучший рейтинг: <b>${best}</b></p>` : ''}
    </section>
    <section><h2>Режим</h2><div class="opts">${opt(DIFFICULTIES, k => m.mode === k, 'mode')}</div></section>
    <section><h2>Стиль участника</h2><div class="opts">${opt(STYLES, k => m.style === k, 'style')}</div></section>
    <section><h2>Модификаторы</h2><div class="opts">${opt(MODIFIERS, k => !!m.mods[k], 'mod')}</div>
      <label class="seed">Сид забега <input id="seed" inputmode="numeric" maxlength="10" placeholder="случайный" value="${esc(m.seed)}"></label></section>
    <section><h2>Достижения: ${got} из ${Object.keys(ACHIEVEMENTS).length}</h2><div class="achs">${Object.entries(ACHIEVEMENTS).map(([k, a]) =>
      `<div class="achv ${Engine.ach[k] ? 'got' : ''}"><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`).join('')}</div></section>
  </main>`;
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
  const r = Engine.run, s = r.stage, t = s.thr, total = Engine.totalScore(), max = s.tours.length * 300;
  const official = s.kind === 'official', hidden = Engine.passHidden();
  const mark = (v, cls, label, txt) => `<div class="mark ${cls} ${total >= v ? 'hit' : ''}" style="left:${v / max * 100}%"><i></i><span>${label} <b>${txt}</b></span></div>`;
  return `<section class="thr"><div class="thr-score"><b>${total}</b><span>из ${max}${official ? ` · день ${s.day + 1}/${s.tours.length}` : ''}</span></div>
    <div class="thr-bar"><i style="width:${total / max * 100}%"></i>
      ${official && !hidden ? mark(t.pass, 'pass', 'Проход', t.pass) : ''}${mark(t.skill, 'skill', 'Навык', t.skill)}${mark(t.artifact, 'art', 'Артефакт', t.artifact)}</div>
    ${official && hidden ? `<div class="thr-hidden">Проход <b>${Engine.passLabel()}</b></div>` : ''}</section>`;
}
function tagChips(task) {
  return task.suspects.map(t => {
    const c = task.revealed.includes(t) ? 'yes' : task.excluded.includes(t) ? 'no' : '';
    return `<span class="tag ${c}">#${t}${c ? '' : '?'}</span>`;
  }).join('');
}
function subRow(run, task, s, i) {
  const open = computeOpenTier(run, task), okT = s.tier <= open, okP = s.need <= task.progress;
  const p = s.ac ? 100 : clamp(task.progress / s.need * 100);
  const st = s.ac ? '<span class="v AC">AC</span>'
    : okT && okP ? `<span class="v ready">${s.last ? s.last + ', можно ещё раз' : 'готов к посылке'}</span>`
    : `<span class="v wait">${[!okT ? `нужен Tier ${s.tier}` : '', !okP ? `ещё ${s.need - task.progress} кода` : ''].filter(Boolean).join(', ')}</span>`;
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
  const hand = t.hand.map((u, i) => { const fresh = !UI.seenHand.has(u); return cardHTML(cardOf(r, u), { play: true, act: 'play', key: i < 9 ? i + 1 : (i === 9 ? 0 : ''), fresh }); }).join('');
  UI.seenHand = new Set(t.hand);
  const last = t.turn === META.turnsPerTour, tired = META.fatigue[t.turn - 1] || 0;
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
          <span class="${task.bugs ? 'bad' : ''}">Багов <b>${task.bugs}</b></span>${task.shield ? '<span class="ok">защита от WA</span>' : ''}${task.noBugs ? `<span class="ok">без багов: ещё ${task.noBugs} CODE</span>` : ''}</div></div>
      </div>
      <table class="subs"><thead><tr><th>#</th><th>Tier</th><th class="num">Баллы</th><th>Код</th><th>Статус</th></tr></thead><tbody>${task.subs.map((s, i) => subRow(r, task, s, i)).join('')}</tbody></table>
    </section>
    <aside class="side">
      ${r.artifacts.length ? `<div class="relics">${r.artifacts.map(relic).join('')}</div>` : ''}
      <div class="log" id="log"><h3>Лог тестирующей системы</h3>${r.log.slice().reverse().map(l => `<div class="${l.cls}"><time>${l.t}</time>${esc(l.text)}</div>`).join('')}</div>
    </aside>
  </main>
  <footer class="dock">
    <div class="actions">
      <div class="focus" title="Фокус"><label>Фокус</label><span class="dots">${dots}</span><b>${t.focus}</b></div>
      <button class="btn" data-act="type" ${t.focus < 1 || solved ? 'disabled' : ''} title="Клавиша Q">Набрать код <small>1 Ф · +${typeCodePower(r, task)}</small></button>
      <button class="btn" data-act="think" ${thinkOff ? 'disabled' : ''} title="Клавиша W. Каждый следующий раз за ход дороже">Подумать <small>${Engine.thinkCost()} Ф · карта</small></button>
      <button class="btn submit ${ready.length ? (chance ? 'risky' : 'safe') : ''}" data-act="submit" ${ready.length ? '' : 'disabled'} title="Клавиша S">Submit Solution <small>${ready.length ? `+${readyPts} · ${chance ? `провал ${chance}%, −${failDamage(r, task, 'WA')}` : 'без риска'}` : 'нечего сдавать'}</small></button>
      <span class="piles">Колода ${t.draw.length} · сброс ${t.discard.length} · рука ${t.hand.length}/${handLimit(r)}</span>
      <button class="btn primary end" data-act="end" title="Клавиша E">${UI.warnEnd ? 'Всё равно закончить?' : last ? 'Закончить тур' : 'Конец хода'} <small>${UI.warnEnd ? `не сдано: ${Engine.unsentTasks().map(x => 'ABC'[tasks.indexOf(x)]).join(', ')}` : tired ? `усталость −${tired}` : '+1 карта'}</small></button>
    </div>
    <div class="hand">${hand || '<p class="dim">Рука пуста. Наберите код вручную или подумайте.</p>'}</div>
  </footer>`;
}

/* ================= Перерыв между днями ================= */
function screenBetween() {
  const r = Engine.run, s = r.stage, sum = s.scores.reduce((a, b) => a + b, 0), hidden = Engine.passHidden(), left = s.thr.pass - sum;
  return header() + `<main class="page"><section class="panel"><p class="kicker">Вечер после дня ${s.day + 1} из ${s.tours.length}</p>
    <h2>${s.scores[s.scores.length - 1]} баллов за день, всего ${sum}</h2>
    <p>${hidden ? `Проходной: ${Engine.passLabel()}.` : left > 0 ? `До проходного (${s.thr.pass}) не хватает ${left}.` : `Проходной (${s.thr.pass}) уже набран.`} Навык: ${s.thr.skill}, артефакт: ${s.thr.artifact}.</p>
    <div class="opts">
      <button class="opt" data-act="break" data-v="sleep"><b>Выспаться</b><span>+${META.sleepHeal} Менталки</span></button>
      <button class="opt" data-act="break" data-v="review"><b>Разбор полётов</b><span>Убрать проклятие или лишнюю карту из колоды</span></button>
      <button class="opt" data-act="break" data-v="templates"><b>Повторить шаблоны</b><span>+1 Фокус на первом ходу следующего дня</span></button>
    </div></section></main>`;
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
    ${w.official ? '<p>За проход олимпиады: +1 Базовый Tier.</p>' : ''}
    ${!skill ? '<p>В этот раз без наград. Следующий комплект может лечь лучше.</p>' : ''}
    ${canSkill ? `<h3>Награда за навык${w.skillPicks > 1 ? `: выберите ${w.skillPicks} разного вида` : ': выберите одну'}</h3>` : ''}
    ${free('tier') ? `<button class="opt wide" data-act="skillTier" ${r.tierCooldown ? 'disabled' : ''}><b>+1 Базовый Tier</b><span>${r.tierCooldown ? `Знания укладываются: станет доступно через этапов: ${r.tierCooldown}` : `Было ${r.base}, станет ${r.base + 1}. Потом ${META.tierCooldown} этапа недоступно.`}</span></button>` : ''}
    ${free('card') ? `<h4>Добавить карту в колоду</h4><div class="cards">${w.cards.map(id => cardHTML({ id, up: 0 }, { act: 'skillCard', v: id })).join('')}</div>` : ''}
    ${free('upgrade') && w.upgrades.length ? `<h4>Улучшить карту: +25% прогресса и +1 Tier (отладке: +1 снятый баг)</h4><div class="cards">${w.upgrades.map(u => cardHTML(cardOf(r, u), { act: 'skillUp' })).join('')}</div>` : ''}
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
    ${r.medals.length ? `<div class="medals">${r.medals.map(m => `<div><span class="medal ${m.medal}"></span>${esc(MAIN_OLYMPIADS.find(o => o.id === m.id).name)}</div>`).join('')}</div>` : ''}
    <table class="stats">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
    ${r.artifacts.length ? `<div class="relics">${r.artifacts.map(relic).join('')}</div>` : ''}
    <div class="row"><button class="btn primary big" data-act="menu">В меню</button></div></section></main>`;
}

/* ================= Модальные окна ================= */
function modalHTML() {
  const r = Engine.run;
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
  if (UI.modal === 'help') {
    return `<div class="veil" data-act="close"><div class="modal help" role="dialog" aria-modal="true"><h2>Как играть</h2>
      <p><b>Цель.</b> Пройти цепочку олимпиад. Перед каждой — ${META.trainingsPerOlympiad} тренировки без проходного: на них вы усиливаете колоду.</p>
      <p><b>Сабтаск сдаётся</b>, когда выполнены два условия: открытый Tier не ниже Tier сабтаска и набрано достаточно кода. После этого нажмите Submit: одна посылка сдаёт все готовые сабтаски сразу. Несданное в конце тура сгорает.</p>
      <p><b>Tier</b> = Базовый Tier + Tier лучшей карты, сыгранной на задаче. <b>Код</b> накапливается от всех карт.</p>
      <p><b>Теги.</b> Под условием видны подозреваемые теги, среди них спрятаны все настоящие. Гипотеза раскрывает или исключает тег; если лишних не осталось, теги вычисляются сами. Раскрытый тег усиливает алгоритмы с этим тегом.</p>
      <p><b>Баги.</b> Каждый баг — ${META.bugChance * 100}% провала посылки. Провал бьёт по Менталке, зато находит один баг.</p>
      <p><b>Ход.</b> ${META.focusPerTurn} Фокуса, рука не сбрасывается, каждый ход +1 карта. Первый AC на задаче тоже даёт карту. Без карт можно набирать код и думать. С 5-го хода копится усталость.</p>
      <p><b>Пороги.</b> Навык даёт выбор улучшения, артефакт — реликвию. Они считаются от сложности выпавшего комплекта.</p>
      <p><b>Клавиши.</b> 1–9 — карта, A / B / C — задача, Q — набрать код, W — подумать, S — Submit, E — конец хода.</p>
      <div class="row"><button class="btn primary" data-act="close">Понятно</button></div></div></div>`;
  }
  return '';
}

/* ================= Рендер и анимации ================= */
const SCREENS = { menu: screenMenu, prep: screenPrep, tour: screenTour, between_tours: screenBetween, stage_reward: screenReward, gameover: screenEnd, victory: screenEnd };
UI.screen = 'menu';
let lastScreen = '';
function render() {
  const name = UI.screen === 'menu' ? 'menu' : Engine.run.screen;
  const hand = document.querySelector('.hand'), sx = hand ? hand.scrollLeft : 0, mod = document.querySelector('.modal'), my = mod ? mod.scrollTop : 0;
  $app.className = 's-' + name;
  $app.innerHTML = SCREENS[name]() + modalHTML();
  const h2 = document.querySelector('.hand'); if (h2) h2.scrollLeft = sx;
  const m2 = document.querySelector('.modal'); if (m2) m2.scrollTop = my;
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
  else el.textContent = (f.type === 'ach' ? 'Достижение: ' : '') + f.text;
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
  menu: () => { Engine.save(); UI.screen = 'menu'; UI.modal = null; },
  modal: v => { UI.modal = v; }, close: () => { UI.modal = null; },
  event: v => Engine.resolveEvent(+v), closeEvent: () => Engine.closeEvent(), start: v => Engine.startStage(v),
  tab: v => Engine.setActive(+v), play: v => Engine.playCard(+v), type: () => Engine.typeCode(), think: () => Engine.think(), submit: () => Engine.submit(),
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
  render();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  if (b.classList.contains('veil') && e.target !== b) return;
  act(b.dataset.act, b.dataset.v);
});
document.addEventListener('input', e => { if (e.target.id === 'seed') { e.target.value = e.target.value.replace(/\D/g, ''); UI.menu.seed = e.target.value; } });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && UI.modal) { act('close'); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || UI.screen === 'menu' || UI.modal || !Engine.run || Engine.run.screen !== 'tour' || Engine.run.pick) return;
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit) { const u = Engine.run.tour.hand[(+digit[1] + 9) % 10]; if (u !== undefined) act('play', u); return; }
  const map = { KeyA: ['tab', 0], KeyB: ['tab', 1], KeyC: ['tab', 2], KeyQ: ['type'], KeyW: ['think'], KeyS: ['submit'], KeyE: ['end'] }[e.code];
  if (map) act(map[0], map[1]);
});
render();