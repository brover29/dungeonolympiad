/* =====================================================================
   mechanics.js — ФОРМУЛЫ И ПРАВИЛА (без интерфейса и сохранений)
   ===================================================================== */
'use strict';

/* ---------- Детерминированный генератор: перезагрузка не меняет удачу ---------- */
function rngNext(holder) {
  holder.rng = (holder.rng + 0x6D2B79F5) | 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rInt = (h, a, b) => a + Math.floor(rngNext(h) * (b - a + 1));
const rPick = (h, arr) => arr[Math.floor(rngNext(h) * arr.length)];
function rShuffle(h, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rngNext(h) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const lerpTable = (table, x) => {
  const i = Math.max(0, Math.min(table.length - 1, Math.floor(x)));
  const j = Math.min(table.length - 1, i + 1);
  return table[i] + (table[j] - table[i]) * Math.min(1, x - i);
};

/* ---------- Пассивки боссов ---------- */
const BOSS_PASSIVES = {
  interactive: { name: 'Интерактивка', desc: 'Карты DEBUG снимают на 1 баг меньше (минимум 1).', debugPenalty: 1 },
  tl:          { name: 'Жёсткий TL 1.0s', desc: 'Карты CODE без раскрытого совпадения тега дают на 30% меньше прогресса. Пропихнуть труднее на 15%.', codeMul: 0.7, pushPenalty: 0.15 },
  heavy:       { name: 'Тяжёлая реализация', desc: 'Если в этот ход вы играли сюда карты или набирали код, в конце хода +1 баг.', endTurnBug: 1 },
  corner:      { name: 'Хитрые крайние случаи', desc: 'Проваленный Submit наносит на 6 урона больше.', failDamage: 6 },
  antihash:    { name: 'Антихеш-тесты', desc: 'Каждый баг повышает шанс провала ещё на 10%.', bugChance: 0.10 },
  memory:      { name: 'Лимит памяти 16 МБ', desc: 'Карты стоимостью 2 и больше дают на 25% меньше прогресса.', bigMul: 0.75 },
  blind:       { name: 'Без фидбека', desc: 'Проваленный Submit не помогает найти баг.', noFind: 1 },
  fog:         { name: 'Мутное условие', desc: 'Подозреваемых тегов на 2 больше.', suspects: 2 },
};
const passive = (task, key) => (task.boss && BOSS_PASSIVES[task.boss][key]) || 0;

/* ---------- Сумма бонусов артефактов и стиля ---------- */
function modSum(run, key) {
  let s = (STYLES[run.style] && STYLES[run.style].mods[key]) || 0;
  for (const id of run.artifacts) s += ARTIFACTS[id].mods[key] || 0;
  return s;
}

/* ---------- Tier ---------- */
const computeBaseTier = run => run.base + modSum(run, 'baseTier') + (run.tour ? run.tour.tierBonus : 0);
const computeOpenTier = (run, task) => computeBaseTier(run) + task.bonus;
const handLimit = run => META.handLimit + modSum(run, 'handLimit');
const cardOf = (run, uid) => run.deck.find(c => c.uid === uid);

/* ---------- Сила карты на задаче ----------
   hit: true/false — принудительный исход гипотезы; undefined — только по раскрытым тегам */
function computeCardImpact(run, inst, task, hit) {
  const d = CARDS[inst.id];
  const t = run.tour;
  const lvl = inst.up || 0;
  const held = t.held[inst.uid] || 0;
  const official = run.stage.kind === 'official';
  let tier = (d.tier || 0) + lvl;
  let progress = d.progress || 0;
  let bugs = d.bugs || 0;
  const known = !!(d.tag && task && task.revealed.includes(d.tag));
  const isHit = hit === undefined ? known : hit;

  if (d.hypothesis) {
    if (isHit) { tier += d.hit.tier; progress += d.hit.progress; }
    else progress += d.miss.progress;
  } else if (d.tagBonus && known) {
    tier += d.tagBonus.tier; progress += d.tagBonus.progress;
  }
  if (d.held) {
    progress += Math.min(d.held.max, held * d.held.progress);
    if (d.held.tierEvery) tier += Math.min(3, Math.floor(held / d.held.tierEvery));
  }
  if (d.perHand) progress += d.perHand.progress * t.hand.filter(u => u !== inst.uid && CARDS[cardOf(run, u).id].type === d.perHand.type).length;
  if (d.bigHand && t.hand.length >= d.bigHand.min) { tier += d.bigHand.tier; progress += d.bigHand.progress; }
  if (d.onTraining && !official) { tier += d.onTraining.tier; progress += d.onTraining.progress; }
  if (d.onOfficial && official) { tier += d.onOfficial.tier; progress += d.onOfficial.progress; }
  if (d.fresh && task && !task.subs.some(s => s.ac)) progress += d.fresh.progress;
  if (d.perSolved) {
    const n = run.stage.tours[run.stage.day].reduce((a, x) => a + x.subs.filter(s => s.ac).length, 0);
    progress += Math.min(d.perSolved.max, n * d.perSolved.progress);
  }

  if (d.late && task && task.subs.filter(s => s.ac).length >= d.late.min) { tier += d.late.tier; progress += d.late.progress; }

  if (d.type === 'IDEA') tier += modSum(run, 'ideaTier');
  progress *= 1 + 0.25 * lvl;
  if (d.type === 'CODE') {
    progress += modSum(run, 'codeProgress');
    if (task && task.boss === 'tl' && !known) progress *= BOSS_PASSIVES.tl.codeMul;
    bugs += t.hand.filter(u => cardOf(run, u).id === 'offbyone').length;
    if (!t.codeThisTurn) bugs -= modSum(run, 'firstCodeBug');
    if (task && task.noBugs > 0) bugs = 0;
  }
  if (task && task.boss) progress *= 1 + modSum(run, 'bossProgress');
  if (task && task.boss === 'memory' && d.cost >= 2) progress *= BOSS_PASSIVES.memory.bigMul;
  let debug = d.debug || 0;
  if (d.type === 'DEBUG') {
    debug += modSum(run, 'debugBonus') + lvl;
    progress += modSum(run, 'debugProgress');
    if (task) debug = Math.max(1, debug - passive(task, 'debugPenalty'));
  }
  return { tier, progress: Math.round(progress), bugs: Math.max(0, bugs), debug, known };
}
/* Итоговый Tier = Базовый Tier игрока + Tier карты + бонусы */
const computeCardEffectiveTier = (run, inst, task, hit) => computeBaseTier(run) + computeCardImpact(run, inst, task, hit).tier;

function computeCardCost(run, inst) {
  const d = CARDS[inst.id];
  return Math.max(0, d.cost - (run.tour.cardsPlayed === 0 ? modSum(run, 'firstDiscount') : 0));
}
const typeCodePower = (run, task) => Math.round((META.typeCode + modSum(run, 'typeCode') + Math.floor(computeBaseTier(run) / 3)) * (task.boss === 'tl' ? 0.7 : 1));

/* ---------- Submit ---------- */
const readySubs = (run, task) => task.subs.filter(s => !s.ac && s.tier <= computeOpenTier(run, task) && s.need <= task.progress);
const failChance = (run, task) => Math.min(META.bugChanceMax,
  task.bugs * (META.bugChance + modSum(run, 'bugChance') + passive(task, 'bugChance')));
function failDamage(run, task, verdict) {
  let d = META.failDamage + modSum(run, 'failDamage') + passive(task, 'failDamage');
  if (verdict === 'TLE' && run.mods.strict) d += 5;
  d += 4 * run.tour.hand.filter(u => cardOf(run, u).id === 'impostor').length;
  return Math.max(1, d);
}
/* ---------- «Пихать»: кода хватает, а Tier — нет ---------- */
const pushTarget = (run, task) => {
  const open = computeOpenTier(run, task);
  return task.subs.find(s => !s.ac && s.tier > open && s.need <= task.progress && s.tier - open < META.pushChance.length) || null;
};
function pushChance(run, task, sub) {
  const base = META.pushChance[sub.tier - computeOpenTier(run, task)] || 0;
  const c = base + (task.push || 0) + modSum(run, 'push') - task.bugs * META.pushBug - passive(task, 'pushPenalty');
  return Math.max(0.02, Math.min(0.9, c));
}
const taskScore = task => task.subs.reduce((a, s) => a + (s.ac ? s.pts : 0), 0);
const tourScore = tasks => tasks.reduce((a, t) => a + taskScore(t), 0);

/* ---------- Генератор сабтасков: непоследовательные Tier, сумма ровно 100 ---------- */
function splitByWeights(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map(w => Math.max(1, Math.floor(total * w / sum)));
  out[out.length - 1] += total - out.reduce((a, b) => a + b, 0);
  return out;
}
function generateSubtasks(h, lo, hi, n, work) {
  n = Math.max(4, Math.min(8, n));
  hi = Math.max(hi, lo + n - 1);
  if (hi > 20) { lo -= hi - 20; hi = 20; }
  const inner = [];
  for (let v = lo + 1; v < hi; v++) inner.push(v);
  const tiers = [lo, ...rShuffle(h, inner).slice(0, n - 2), hi].sort((a, b) => a - b);
  const pts = splitByWeights(100, tiers.map((_, i) => 1 + i * 0.35 + rngNext(h) * 0.5));
  const inc = tiers.map((_, i) => 1 + i * 0.2 + rngNext(h) * 0.3);
  const total = inc.reduce((a, b) => a + b, 0);
  let acc = 0;
  return tiers.map((tier, i) => {
    acc += inc[i];
    return { tier, pts: pts[i], need: Math.round(work * acc / total), ac: false, last: null };
  });
}

/* ---------- Кривые сложности: точки — официальные олимпиады, между ними плавно ---------- */
const CURVES = {
  /* этап:        старт Рай Обл Респа IZhO От1 От2 IOI */
  work:           [170, 200, 255, 310, 360, 400, 435, 470],   // объём кода на задачу
  parTier:        [4,  6.2, 9.4, 12.2, 14.2, 16.2, 18, 19.2], // какой Tier ожидаем открыть
  parProgress:    [330, 400, 500, 605, 710, 795, 855, 905],   // сколько прогресса ожидаем за тур
};
const stageX = idx => (idx + 1) / (META.trainingsPerOlympiad + 1);

/* ---------- Генератор задачи ---------- */
function generateTask(h, tpl, stage, slot, opts) {
  const all = Object.keys(TAGS);
  let tags = tpl.tags.slice();
  if (rngNext(h) < 0.4) {
    const other = all.filter(x => !tags.includes(x));
    tags[Math.floor(rngNext(h) * tags.length)] = rPick(h, other);
  }
  tags = rShuffle(h, tags);
  const span = stage.hi - stage.lo;
  const shift = opts.tier || 0;
  const lo = Math.min(17, stage.lo + shift + (slot === 2 && span > 5 ? 1 : 0));
  const hi = Math.min(20, stage.lo + shift + Math.round(span * [0.65, 0.85, 1][slot]) + (tpl.coffin ? 1 : 0));
  const n = rInt(h, stage.subs[0], stage.subs[1]) - (slot === 0 ? 1 : 0);
  const work = lerpTable(CURVES.work, stageX(opts.idx)) * [0.88, 1, 1.12][slot] * (tpl.coffin ? 1.12 : 1);
  const chance = stage.kind === 'official' ? [0.1, 0.35, stage.band ? 1 : 0.6][slot] : [0, 0.12, 0.35][slot];
  const boss = tpl.coffin || rngNext(h) < chance ? rPick(h, Object.keys(BOSS_PASSIVES)) : null;
  const nSus = Math.min(7, tags.length + Math.max(1, 2 + opts.extraSuspects + (boss === 'fog' ? 2 : 0)));
  const decoys = rShuffle(h, all.filter(x => !tags.includes(x))).slice(0, nSus - tags.length);
  return {
    name: tpl.name, text: tpl.text, coffin: !!tpl.coffin, boss, tags,
    suspects: all.filter(x => tags.includes(x) || decoys.includes(x)),
    revealed: [], excluded: [],
    subs: generateSubtasks(h, lo, hi, n, work),
    bonus: 0, progress: 0, bugs: 0, shield: false, noBugs: 0, touched: false, firstAc: false,
  };
}
function generateTour(h, stage, opts, used) {
  const pool = TASKS_POOL.filter(t => stage.band >= t.band[0] && stage.band <= t.band[1]);
  const coffinP = (stage.kind === 'official' ? 0.35 : 0.15) + stage.band * 0.04;
  return [0, 1, 2].map(slot => {
    const wantCoffin = slot === 2 && rngNext(h) < coffinP;
    let c = pool.filter(t => !!t.coffin === wantCoffin && !used.includes(t.name));
    if (!c.length) c = pool.filter(t => !t.coffin);
    const tpl = rPick(h, c);
    used.push(tpl.name);
    return generateTask(h, tpl, stage, slot, opts);
  });
}

/* ---------- Ожидаемый результат: жадно решаем комплект «средним» участником этапа ---------- */
function expectedScore(tasks, tier, progress) {
  let sum = 0;
  for (const dt of [-1.5, 0, 1.5]) {
    let left = progress, score = 0;
    const done = tasks.map(() => 0), spent = tasks.map(() => 0);
    for (;;) {
      let best = null;
      tasks.forEach((t, i) => {
        let p = 0;
        for (let k = done[i]; k < t.subs.length; k++) {
          const s = t.subs[k];
          if (s.tier > tier + dt) break;
          p += s.pts;
          const cost = s.need - spent[i];
          if (cost <= left && (!best || p / cost > best.r)) best = { i, k, p, cost, r: p / cost };
        }
      });
      if (!best) break;
      left -= best.cost; score += best.p;
      done[best.i] = best.k + 1; spent[best.i] += best.cost;
    }
    sum += score / 3;
  }
  return sum;
}
function computeThresholds(run, idx, tours, formatThr, tierShift) {
  const x = stageX(idx);
  const e = tours.reduce((a, t) => a + expectedScore(t, lerpTable(CURVES.parTier, x) + (tierShift || 0), lerpTable(CURVES.parProgress, x)), 0);
  const mul = DIFFICULTIES[run.mode].thr * (run.mods.competition ? 1.07 : 1) * (formatThr || 1);
  const cap = tours.length * 300;
  const r = 1 + modSum(run, 'rewardThr');
  const pass = Math.round(Math.min(cap * 0.85, e * THRESHOLDS.pass * mul));
  const skill = Math.max(pass + 1, Math.round(Math.min(cap * 0.92, e * THRESHOLDS.skill * mul * r)));
  const artifact = Math.max(skill + 1, Math.round(Math.min(cap * 0.97, e * THRESHOLDS.artifact * mul * r)));
  return { pass, skill, artifact, expected: Math.round(e) };
}

/* ---------- Таблица результатов олимпиады ----------
   Соперники набирают баллы на тех же задачах и сабтасках, медали — по тем же порогам.
   Свой генератор, чтобы таблица не влияла на удачу забега. */
function buildStandings(run, band) {
  const s = run.stage, thr = s.thr, h = { rng: (run.seed ^ Math.imul(run.stageIdx + 1, 0x9E3779B1)) | 0 };
  const max = s.tours.length * 300, rows = [], used = new Set();
  while (rows.length < STANDINGS.size[band] - 1) {
    const from = rPick(h, STANDINGS.from[band]), abroad = STANDINGS.names[from];
    const nick = `${rPick(h, abroad || STANDINGS.names['Казахстан'])} ${rPick(h, [...STANDINGS.letters])}.`;
    if (used.has(nick)) continue;
    used.add(nick);
    const gauss = (rngNext(h) + rngNext(h) + rngNext(h) + rngNext(h) - 2) * 1.73;   // примерно нормальное
    let left = Math.max(0, Math.min(max * 0.99, thr.pass * (0.86 + 0.4 * gauss)));
    const tasks = s.tours.flat(), w = tasks.map((_, i) => [1.3, 1, 0.7][i % 3] * (0.6 + rngNext(h) * 0.8));
    const pts = tasks.map((t, i) => {
      const want = left * w[i] / w.slice(i).reduce((a, b) => a + b, 0);
      let sum = 0, best = 0;
      for (const x of t.subs) { sum += x.pts; if (Math.abs(sum - want) < Math.abs(best - want)) best = sum; }
      left = Math.max(0, left - best);
      return best;
    });
    rows.push({ n: nick, o: abroad ? from : `${from}, ${rPick(h, STANDINGS.grades)} класс`, p: pts, t: pts.reduce((a, b) => a + b, 0) });
  }
  const mine = s.tours.flat().map(taskScore);
  rows.push({ n: 'Вы', o: STYLES[run.style].name, p: mine, t: mine.reduce((a, b) => a + b, 0), me: true });
  rows.sort((a, b) => b.t - a.t || (b.me ? 1 : 0) - (a.me ? 1 : 0));
  rows.forEach((r, i) => {
    r.r = i && rows[i - 1].t === r.t ? rows[i - 1].r : i + 1;                       // равные баллы — равное место
    r.m = r.t >= thr.artifact ? 'gold' : r.t >= thr.skill ? 'silver' : r.t >= thr.pass ? 'bronze' : '';
  });
  return { title: '', days: s.tours.length, place: rows.find(r => r.me).r, size: rows.length, rows };
}

/* ---------- Награды ---------- */
function rollCardId(h, band, forced) {
  const w = [[62, 33, 5], [54, 37, 9], [46, 40, 14], [40, 42, 18], [35, 43, 22], [32, 43, 25], [30, 43, 27]][band];
  let r = rngNext(h) * 100, rar = forced;
  if (!rar) rar = r < w[0] ? 'c' : r < w[0] + w[1] ? 'u' : 'r';
  return rPick(h, Object.keys(CARDS).filter(id => CARDS[id].rar === rar));
}
function rollRewardCards(h, band, n) {
  const out = [];
  for (let guard = 0; out.length < n && guard < 200; guard++) {
    const id = rollCardId(h, band);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}
