/* =====================================================================
   engine.js — СОСТОЯНИЕ И ЦИКЛ ИГРЫ
   Интерфейс вызывает методы Engine.*, читает Engine.run и очередь Engine.fx.
   ===================================================================== */
'use strict';

const Store = {
  slot: '',            // чьи данные: '' — гость, ':uid' — аккаунт (переключает cloud.js)
  onChange: null,      // cloud.js узнаёт отсюда, что прогресс изменился
  get(key, def) { try { const v = localStorage.getItem(key + this.slot); return v ? JSON.parse(v) : def; } catch (e) { return def; } },
  set(key, val) { try { localStorage.setItem(key + this.slot, JSON.stringify(val)); } catch (e) { /* хранилище недоступно */ } if (this.onChange) this.onChange(); },
  del(key) { try { localStorage.removeItem(key + this.slot); } catch (e) { /* хранилище недоступно */ } if (this.onChange) this.onChange(); },
};

const Engine = {
  run: null,
  stages: [],
  fx: [],              // события для анимаций, интерфейс их вычитывает
  ach: {},
  total: {},
  /* Достижения и статистика: при запуске и когда cloud.js сменил данные */
  loadProfile() {
    this.ach = Store.get(META.achKey, {});
    this.total = Object.assign({ runs: 0, ac: 0, hits: 0, pushes: 0, styles: [] }, Store.get(META.totalKey, {}));
  },

  /* ================= Классы и накопительная статистика ================= */
  styleOpen(id) { const u = STYLES[id].unlock; return !u || !!this.ach[u]; },
  totalValue(key) { const v = this.total[key]; return Array.isArray(v) ? v.length : v; },
  addTotal(key, v) {
    if (Array.isArray(this.total[key])) { if (!this.total[key].includes(v)) this.total[key].push(v); }
    else this.total[key] += v;
    Store.set(META.totalKey, this.total);
    for (const [id, a] of Object.entries(ACHIEVEMENTS)) if (a.total === key && this.totalValue(key) >= a.n) this.unlock(id);
  },

  /* ================= Забег ================= */
  newRun({ mode = 'base', mods = {}, style = 'coder', seed } = {}) {
    if (!this.styleOpen(style)) style = 'coder';
    const s = Number.isFinite(seed) ? seed >>> 0 : Math.floor(Math.random() * 1e9);
    const mental = DIFFICULTIES[mode].mental;
    this.run = {
      v: 4, seed: s, rng: s | 0, mode, mods, style, screen: 'prep',
      stageIdx: 0, base: META.startBaseTier, mental, maxMental: mental,
      deck: [], nextUid: 1, artifacts: [], medals: [], log: [],
      stage: null, tour: null, reward: null, event: null, pick: null, nextDayFocus: 0, tierCooldown: 0, lastEvent: -1,
      stats: { score: 0, tours: 0, cards: 0, ac: 0, fails: 0, hits: 0, misses: 0, best: 0, discards: 0, curses: 0 },
    };
    this.stages = buildStagesList(mode);
    const st = STYLES[style], deck = STARTER_DECK.slice();
    (st.drop || []).forEach(id => deck.splice(deck.indexOf(id), 1));
    [...deck, ...st.extra].forEach(id => this.addCard(id));
    if (st.mods.maxMental) { this.run.maxMental += st.mods.maxMental; this.run.mental = this.run.maxMental; }
    for (let i = 0; i < (st.relic || 0); i++) this.addArtifact(rPick(this.run, Object.keys(ARTIFACTS).filter(a => !this.run.artifacts.includes(a))));
    this.addTotal('runs', 1);
    this.save();
  },
  hasSave() { const s = Store.get(META.saveKey, null); return !!(s && s.v === 4); },
  load() {
    const s = Store.get(META.saveKey, null);
    if (!s || s.v !== 4 || !DIFFICULTIES[s.mode]) return false;
    this.run = s;
    this.stages = buildStagesList(s.mode);
    return true;
  },
  save() { if (this.run && !['gameover', 'victory'].includes(this.run.screen)) Store.set(META.saveKey, this.run); },
  stageDef() { return this.stages[this.run.stageIdx]; },
  tasks() { return this.run.stage.tours[this.run.stage.day]; },
  task() { return this.tasks()[this.run.tour.active]; },

  log(text, cls = '') {
    this.run.log.push({ t: this.run.tour ? this.run.tour.turn : 0, text, cls });
    if (this.run.log.length > 60) this.run.log.shift();
  },
  unlock(id) {
    if (this.ach[id]) return;
    this.ach[id] = true;
    Store.set(META.achKey, this.ach);
    this.fx.push({ type: 'ach', text: 'Достижение: ' + ACHIEVEMENTS[id].name });
    for (const s of Object.values(STYLES)) if (s.unlock === id) this.fx.push({ type: 'ach', text: 'Открыт класс: ' + s.name });
  },

  /* ================= Колода и ресурсы ================= */
  addCard(id) { const c = { uid: this.run.nextUid++, id, up: 0 }; this.run.deck.push(c); if (this.run.deck.length >= 25) this.unlock('bigdeck'); return c; },
  removeCard(uid) {
    const r = this.run;
    r.deck = r.deck.filter(c => c.uid !== uid);
    if (r.tour) for (const p of ['hand', 'draw', 'discard', 'exhaust']) r.tour[p] = r.tour[p].filter(u => u !== uid);
  },
  addArtifact(id) {
    this.run.artifacts.push(id);
    const m = ARTIFACTS[id].mods.maxMental;
    if (m) { this.run.maxMental += m; this.heal(m); }
    if (this.run.artifacts.length >= 5) this.unlock('relics');
    if (this.run.artifacts.length >= 10) this.unlock('relics10');
  },
  heal(n) { this.run.mental = Math.max(0, Math.min(this.run.maxMental, this.run.mental + n)); },
  upgradeCard(c) { c.up++; if (c.up >= 2) this.unlock('polished'); },
  /* «Откат» и так убирает все баги: улучшать в нём нечего */
  upgradable() { return this.run.deck.filter(c => !(CARDS[c.id].debug >= 9) && !['CURSE', 'STATE'].includes(CARDS[c.id].type) && !CARDS[c.id].global && c.up < META.maxUpgrade); },

  /* ================= Подготовка к этапу и события ================= */
  resolveEvent(i) {
    const r = this.run;
    if (!r.event || r.event.result) return;
    const opt = EVENTS[r.event.id].options[i];
    if (!opt) return;
    const notes = [];
    r.event.result = notes;
    this.applyEffects(opt.effects, notes);
    if (!notes.length) notes.push('Вы идёте дальше.');
    if (this.checkDeath('Вы выгорели между этапами.')) return;
    this.save();
  },
  applyEffects(e, notes) {
    const r = this.run, band = this.stageDef().band;
    if (e.chance) { this.applyEffects(rngNext(r) < e.chance ? e.win : e.lose, notes); return; }
    if (e.heal) { this.heal(e.heal); notes.push(`${e.heal > 0 ? '+' : '−'}${Math.abs(e.heal)} Менталки`); }
    if (e.base) { r.base += e.base; notes.push(`+${e.base} Базовый Tier`); }
    if (e.card) { const id = rollCardId(r, band, e.card); this.addCard(id); notes.push(`Новая карта: «${CARDS[id].name}»`); }
    for (const c of [e.curse, e.curse2]) if (c) { this.addCard(c); notes.push(`Проклятие: «${CARDS[c].name}»`); }
    if (e.upgrade) {
      const list = this.upgradable();
      if (list.length) { const c = rPick(r, list); this.upgradeCard(c); notes.push(`Улучшена карта «${CARDS[c.id].name}»`); }
    }
    if (e.artifact) {
      const left = Object.keys(ARTIFACTS).filter(a => !r.artifacts.includes(a));
      if (left.length) { const a = rPick(r, left); this.addArtifact(a); notes.push(`Артефакт: «${ARTIFACTS[a].name}»`); }
    }
    if (e.removeCard) { r.pick = { kind: 'remove', then: null }; notes.push('Карта убрана из колоды'); }
  },
  closeEvent() { if (this.run.event && this.run.event.result && !this.run.pick) { this.run.event = null; this.save(); } },

  startStage(format = 'normal') {
    const r = this.run, def = this.stageDef();
    if (r.screen !== 'prep' || r.event || r.pick) return;
    if (def.kind === 'official') format = 'normal';
    const f = TRAINING_FORMATS[format];
    if (f.skip) {
      this.heal(META.restHeal);
      r.pick = { kind: 'remove', then: 'next' };
      this.save();
      return;
    }
    const used = [], tours = [];
    const opts = { tier: f.tier || 0, idx: r.stageIdx, extraSuspects: DIFFICULTIES[r.mode].extraSuspects + modSum(r, 'suspects') };
    for (let d = 0; d < def.days; d++) tours.push(generateTour(r, def, opts, used));
    r.stage = { kind: def.kind, format, day: 0, scores: [], tours, thr: null };
    r.stage.thr = computeThresholds(r, r.stageIdx, tours, f.thr, f.tier);
    this.startTour();
  },
  /* Порог (pass, skill, artifact) с учётом скрытых режимов: число, диапазон или ??? */
  thrLabel(key) {
    const r = this.run, p = r.stage.thr[key];
    if (!this.thrHidden()) return String(p);
    if (!modSum(r, 'thrRange')) return '???';
    const c = p + (r.seed + r.stageIdx * 7 + { pass: 0, skill: 5, artifact: 11 }[key]) % 21 - 10;
    return `${Math.max(1, c - 20)}–${c + 20}`;
  },
  thrHidden() { return DIFFICULTIES[this.run.mode].hiddenPass || !!this.run.mods.hidden; },

  /* ================= Тур ================= */
  startTour() {
    const r = this.run;
    r.screen = 'tour';
    r.log = [];
    r.tour = {
      turn: 1, focus: META.focusPerTurn + modSum(r, 'firstTurnFocus') + (r.stage.kind === 'official' ? modSum(r, 'officialFocus') : 0) + r.nextDayFocus, active: 0,
      hand: [], draw: rShuffle(r, r.deck.map(c => c.uid)), discard: [], exhaust: [], held: {},
      tierBonus: 0, nextFocus: 0, cardsPlayed: 0, thinks: 0, codeThisTurn: 0, blocks: modSum(r, 'blockFail'), fails: 0, hits: 0, discardsThisTurn: 0,
    };
    r.nextDayFocus = 0;
    this.log(`Тур начался. Удачи!`, 'sys');
    const [a, b] = this.tasks();
    if (modSum(r, 'taskAReveal')) { this.revealTags(a, 1); a.progress += modSum(r, 'taskAProgress'); }
    if (modSum(r, 'taskBReveal')) this.revealTags(b, 1);
    this.draw(META.startHand + modSum(r, 'startHand'));
    this.save();
  },
  draw(n) {
    const r = this.run, t = r.tour;
    for (let i = 0; i < n; i++) {
      if (t.hand.length >= handLimit(r)) { this.log('Рука полна: карта не добрана.', 'warn'); return; }
      if (!t.draw.length) { t.draw = rShuffle(r, t.discard); t.discard = []; }
      if (!t.draw.length) return;
      const u = t.draw.pop();
      t.hand.push(u);
      t.held[u] = 0;
    }
  },
  setActive(i) { if (this.run.screen === 'tour' && this.tasks()[i]) { this.run.tour.active = i; this.save(); } },

  /* ---- Теги ---- */
  revealTag(task, tag) {
    if (task.revealed.includes(tag)) return;
    task.revealed.push(tag);
    this.log(`${task.name}: раскрыт тег #${tag}`, 'idea');
  },
  revealTags(task, n) {
    const hidden = task.tags.filter(t => !task.revealed.includes(t));
    (n === 'all' ? hidden : rShuffle(this.run, hidden).slice(0, n)).forEach(t => this.revealTag(task, t));
    this.deduce(task);
  },
  /* Метод исключения: осталось ровно столько подозреваемых, сколько скрытых тегов */
  deduce(task) {
    const cand = task.suspects.filter(t => !task.revealed.includes(t) && !task.excluded.includes(t));
    const left = task.tags.length - task.revealed.length;
    if (left === 0) cand.forEach(t => task.excluded.push(t));
    else if (cand.length === left) {
      cand.forEach(t => this.revealTag(task, t));
      this.log('Тег вычислен методом исключения!', 'ok');
      this.fx.push({ type: 'hit', text: 'Дедукция! #' + cand.join(' #') });
      this.unlock('sherlock');
    }
  },

  /* ---- Почему карту нельзя сыграть (null — можно) ---- */
  cantPlay(uid) {
    const r = this.run, inst = cardOf(r, uid);
    if (r.screen !== 'tour' || r.pick || !inst || !r.tour.hand.includes(uid)) return 'Сейчас нельзя';
    if (computeCardCost(r, inst) > r.tour.focus) return 'Не хватает Фокуса';
    if (!CARDS[inst.id].global && this.task().subs.every(s => s.ac)) return 'Эта задача уже решена на 100';
    return null;
  },
  playCard(uid) {
    if (this.cantPlay(uid)) return false;
    const r = this.run, t = r.tour, inst = cardOf(r, uid), d = CARDS[inst.id];
    const task = d.global ? null : this.task();
    let hit;
    if (d.hypothesis) hit = task.tags.includes(d.tag);
    const wasKnown = d.hypothesis && task.revealed.includes(d.tag);
    const imp = computeCardImpact(r, inst, task, hit);

    t.focus -= computeCardCost(r, inst);
    t.hand = t.hand.filter(u => u !== uid);
    if ((t.held[uid] || 0) >= 6) this.unlock('patience');
    delete t.held[uid];
    t.cardsPlayed++; r.stats.cards++;

    if (d.type === 'CURSE') {
      this.log(`Снято проклятие «${d.name}».`, 'ok');
      this.removeCard(uid);
      r.stats.curses = (r.stats.curses || 0) + 1;
      if (r.stats.curses >= 3) this.unlock('curses');
      this.save();
      return true;
    }
    if (task) this.applyToTask(task, d, imp, hit, wasKnown);
    if (d.type === 'CODE') t.codeThisTurn++;
    this.applyPlayer(d, inst);

    if (d.once) this.removeCard(uid);
    else (d.exhaust ? t.exhaust : t.discard).push(uid);
    if (d.discardOne && t.hand.length) r.pick = { kind: 'discard', draw: d.draw };
    else if (d.draw) this.draw(d.draw);
    if (!this.checkDeath('Менталка закончилась прямо на туре.')) this.save();
    return true;
  },
  applyToTask(task, d, imp, hit, wasKnown) {
    const r = this.run;
    task.touched = true;
    if (d.hypothesis && !wasKnown) {
      if (hit) {
        r.stats.hits++;
        r.tour.hits = (r.tour.hits || 0) + 1;
        if (r.tour.hits >= 3) this.unlock('trio');
        this.addTotal('hits', 1);
        this.revealTag(task, d.tag);
        this.fx.push({ type: 'hit', text: `Гипотеза верна: #${d.tag}` });
        if (modSum(r, 'hitDraw')) this.draw(1);
      } else {
        r.stats.misses++;
        if (!task.excluded.includes(d.tag)) task.excluded.push(d.tag);
        this.log(`${task.name}: #${d.tag} — мимо, тег исключён`, 'warn');
        this.fx.push({ type: 'miss', text: `Мимо: не #${d.tag}` });
      }
      this.deduce(task);
    }
    let tier = imp.tier;
    if (d.gamble) { const g = rInt(r, 0, d.gamble); tier += g; this.log(`Рандом выдал +${g} Tier.`, 'idea'); }
    const before = computeOpenTier(r, task);
    if (d.tier !== undefined) task.bonus = Math.max(task.bonus, tier);
    task.progress = Math.max(0, task.progress + imp.progress - (d.lose || 0));
    if (d.type === 'CODE' && task.noBugs > 0) task.noBugs--;
    if (imp.debug) task.bugs = Math.max(0, task.bugs - imp.debug);
    task.bugs += imp.bugs;
    if (d.shield) task.shield = true;
    if (d.noBugs) task.noBugs = d.noBugs;
    if (d.push) task.push = Math.min(0.6, (task.push || 0) + d.push);
    if (d.pushSafe) task.pushSafe = true;
    if (d.excludeFake) {
      const fake = task.suspects.filter(x => !task.tags.includes(x) && !task.excluded.includes(x));
      rShuffle(r, fake).slice(0, d.excludeFake).forEach(x => { task.excluded.push(x); this.log(`${task.name}: исключён #${x}`, 'idea'); });
      this.deduce(task);
    }
    if (d.reveal) this.revealTags(task, d.reveal);
    const after = computeOpenTier(r, task);
    this.log(`${d.name}: +${imp.progress} прогресса${after > before ? `, открыт Tier ${after}` : ''}${imp.bugs ? `, багов +${imp.bugs}` : ''}`);
    if (after >= 15) this.unlock('tier15');
    if (after >= 20) this.unlock('tier20');
  },
  applyPlayer(d) {
    const r = this.run, t = r.tour;
    if (d.mental) this.heal(-d.mental);
    if (d.heal) this.heal(d.heal);
    if (d.healPerHand) this.heal(d.healPerHand * t.hand.length);
    if (d.focus) t.focus += d.focus;
    if (d.lowMental && r.mental - (d.heal || 0) < d.lowMental.below) { t.focus += d.lowMental.focus; this.heal(d.lowMental.heal); }
    if (d.pushFree) t.pushFree = (t.pushFree || 0) + d.pushFree;
    if (d.nextFocus) t.nextFocus += d.nextFocus;
    if (d.tourTier) { t.tierBonus += d.tourTier; this.log(`Базовый Tier +${d.tourTier} до конца тура.`, 'idea'); }
    if (d.permTier) { r.base += d.permTier; this.log(`Базовый Tier навсегда +${d.permTier}.`, 'ok'); }
    if (d.revealTour) this.tasks().forEach(x => this.revealTags(x, 'all'));
    if (d.addCurse) t.discard.push(this.addCard(d.addCurse).uid);
  },

  /* ---- Базовые действия, доступные без карт ---- */
  typeCode() {
    const r = this.run, t = r.tour, task = this.task();
    if (r.screen !== 'tour' || r.pick || t.focus < 1 || task.subs.every(s => s.ac)) return false;
    t.focus--;
    task.progress += typeCodePower(r, task);
    task.touched = true;
    this.log(`Набран код: +${typeCodePower(r, task)} прогресса`);
    this.save();
    return true;
  },
  thinkCost() { return 1 + this.run.tour.thinks; },
  think() {
    const r = this.run, t = r.tour;
    if (r.screen !== 'tour' || r.pick || t.focus < this.thinkCost() || t.hand.length >= handLimit(r) || !(t.draw.length + t.discard.length)) return false;
    t.focus -= this.thinkCost();
    t.thinks++;
    this.draw(1);
    this.save();
    return true;
  },

  /* ---- Общее для любого AC ---- */
  accept(task, subs) {
    subs.forEach(s => { s.ac = true; s.last = 'AC'; });
    this.run.stats.ac += subs.length;
    this.addTotal('ac', subs.length);
    return subs.reduce((a, s) => a + s.pts, 0);
  },
  afterAccept(task, pts) {
    const r = this.run;
    if (!task.firstAc) { task.firstAc = true; this.heal(META.firstAcHeal + modSum(r, 'acHeal')); this.draw(1); }
    if (taskScore(task) === 100) {
      this.unlock('hundred');
      if (task.coffin) this.unlock('coffin');
      if (this.tasks().filter(x => taskScore(x) === 100).length >= 2) this.unlock('double');
      this.fx.push({ type: 'confetti' });
    }
    this.checkThresholdFx(pts);
  },

  /* ---- «Пихать»: сдать сабтаск, на который не хватает Tier ---- */
  pushCost() { return this.run.tour.pushFree > 0 ? 0 : 1; },
  push() {
    const r = this.run, t = r.tour;
    if (r.screen !== 'tour' || r.pick || t.focus < this.pushCost()) return false;
    const task = this.task(), sub = pushTarget(r, task);
    if (!sub) return false;
    const gap = sub.tier - computeOpenTier(r, task), ok = rngNext(r) < pushChance(r, task, sub);
    t.focus -= this.pushCost();
    if (t.pushFree > 0) t.pushFree--;
    task.push = 0;
    if (ok) {
      const pts = this.accept(task, [sub]);
      this.log(`${task.name}: запихал T${sub.tier}, +${pts} баллов`, 'ok');
      this.fx.push({ type: 'ac', text: `Запихал!  +${pts}` });
      this.unlock('push1');
      if (gap >= 3) this.unlock('pushgap');
      this.addTotal('pushes', 1);
      this.afterAccept(task, pts);
    } else {
      sub.last = 'TLE';
      t.fails++; r.stats.fails++;
      if (task.pushSafe || t.blocks > 0) {
        if (!task.pushSafe) t.blocks--;
        this.log(`${task.name}: не зашло, но обошлось без потерь.`, 'warn');
        this.fx.push({ type: 'tle', text: 'TLE, без потерь' });
      } else {
        const dmg = failDamage(r, task, 'TLE');
        this.heal(-dmg);
        this.log(`${task.name}: не зашло, TLE, −${dmg} Менталки.`, 'bad');
        this.fx.push({ type: 'tle', text: `TLE  −${dmg}` });
      }
    }
    task.pushSafe = false;
    if (!this.checkDeath('Решение не зашло, а нервы кончились.')) this.save();
    return true;
  },

  /* ---- Submit Solution ---- */
  submit() {
    const r = this.run, t = r.tour;
    if (r.screen !== 'tour' || r.pick) return false;
    const task = this.task(), ready = readySubs(r, task);
    if (!ready.length) return false;
    let verdict = 'AC';
    const risk = failChance(r, task);
    if (rngNext(r) < risk) {
      verdict = rngNext(r) < META.waShare ? 'WA' : 'TLE';
      if (verdict === 'WA' && task.shield) { verdict = 'AC'; this.log('Стресс-тест спас от WA.', 'ok'); this.unlock('shield'); }
      else if (verdict === 'TLE' && rngNext(r) < modSum(r, 'tleSave')) { verdict = 'AC'; this.log('#pragma O3 спасла от TLE.', 'ok'); }
    }
    task.shield = false;
    if (verdict === 'AC') {
      const pts = this.accept(task, ready);
      this.log(`${task.name}: Accepted, +${pts} баллов`, 'ok');
      this.fx.push({ type: 'ac', text: `AC  +${pts}` });
      if (risk >= 0.6 - 1e-9) this.unlock('gamble');
      if (ready.length >= 5) this.unlock('five');
      if (pts === 100) this.unlock('oneshot');
      this.afterAccept(task, pts);
    } else {
      ready.forEach(s => { s.last = verdict; });
      const found = passive(task, 'noFind') ? 0 : 1;
      task.bugs = Math.max(0, task.bugs - found);
      t.fails++; r.stats.fails++;
      if (t.blocks > 0) { t.blocks--; this.log(`${task.name}: ${verdict}. Уточка приняла удар.`, 'bad'); this.fx.push({ type: verdict.toLowerCase(), text: `${verdict}  🦆` }); }
      else {
        const dmg = failDamage(r, task, verdict);
        this.heal(-dmg);
        this.log(`${task.name}: ${verdict}, −${dmg} Менталки.${found ? ' Найден 1 баг.' : ''}`, 'bad');
        this.fx.push({ type: verdict.toLowerCase(), text: `${verdict}  −${dmg}` });
      }
    }
    if (!this.checkDeath('Очередной вердикт добил Менталку. Вы встали и вышли из зала.')) this.save();
    return true;
  },
  totalScore() { const s = this.run.stage; return s.scores.reduce((a, b) => a + b, 0) + (s.scores.length > s.day ? 0 : tourScore(this.tasks())); },
  checkThresholdFx(gained) {
    const now = this.totalScore(), was = now - gained, thr = this.run.stage.thr;
    const crossed = k => was < thr[k] && now >= thr[k];
    const s = this.run.stage;
    if (s.kind === 'official' && s.day === s.tours.length - 1 && this.run.tour.turn === META.turnsPerTour && crossed('pass')) s.lastTurnPass = true;   // достижение — в итогах этапа, чтобы не выдать скрытый порог
    if (this.thrHidden()) return;
    if (crossed('artifact')) this.fx.push({ type: 'thr', text: 'Порог артефакта пробит!' }, { type: 'confetti' });
    else if (crossed('skill')) this.fx.push({ type: 'thr', text: 'Порог навыка пробит!' }, { type: 'confetti' });
    else if (crossed('pass') && s.kind === 'official') this.fx.push({ type: 'thr', text: 'Проходной набран!' });
  },

  /* ---- Сброс карт из руки: бесплатно, но проклятия так не убрать ---- */
  discard(uids) {
    const r = this.run, t = r.tour;
    if (r.screen !== 'tour' || r.pick) return false;
    const list = uids.filter(u => t.hand.includes(u) && CARDS[cardOf(r, u).id].type !== 'CURSE');
    if (!list.length) return false;
    t.hand = t.hand.filter(u => !list.includes(u));
    list.forEach(u => { delete t.held[u]; });
    if (!t.discardsThisTurn && modSum(r, 'discardDraw')) this.draw(modSum(r, 'discardDraw'));
    t.discard.push(...list);
    t.discardsThisTurn = (t.discardsThisTurn || 0) + list.length;
    r.stats.discards = (r.stats.discards || 0) + list.length;
    this.log(`Сброшено карт: ${list.length}.`, 'sys');
    if (r.stats.discards >= 15) this.unlock('cleanup');
    this.save();
    return true;
  },
  fatigue() { const n = META.fatigue[this.run.tour.turn - 1] || 0; return n ? Math.max(0, n + modSum(this.run, 'fatigue')) : 0; },

  /* ---- Конец хода ---- */
  unsentTasks() { return this.tasks().filter(t => readySubs(this.run, t).length); },
  endTurn() {
    const r = this.run, t = r.tour;
    if (r.screen !== 'tour' || r.pick) return false;
    this.tasks().forEach(task => {
      const n = passive(task, 'endTurnBug');
      if (n && task.touched && !task.subs.every(s => s.ac)) { task.bugs += n; this.log(`${task.name}: тяжёлая реализация, +1 баг`, 'warn'); }
      task.touched = false;
    });
    const tired = this.fatigue();
    if (tired) {
      this.heal(-tired);
      if (this.checkDeath('Силы кончились раньше, чем контест.')) return true;
    }
    if (t.turn >= META.turnsPerTour) { this.endTour(); return true; }
    t.hand.forEach(u => { t.held[u] = (t.held[u] || 0) + 1; });
    const carry = Math.min(t.focus, modSum(r, 'carryFocus'));
    t.turn++;
    t.focus = META.focusPerTurn + carry + t.nextFocus + (t.turn === META.turnsPerTour ? modSum(r, 'lastTurnFocus') : 0);
    t.nextFocus = 0; t.thinks = 0; t.codeThisTurn = 0; t.discardsThisTurn = 0;
    this.draw(META.drawPerTurn);
    this.save();
    return true;
  },
  endTour() {
    const r = this.run, s = r.stage, score = tourScore(this.tasks());
    s.scores.push(score);
    r.stats.score += score; r.stats.tours++; r.stats.best = Math.max(r.stats.best, score);
    if (score === 300) this.unlock('perfect');
    if (score === 0) this.unlock('zero');
    if (score >= 200 && r.tour.fails === 0) this.unlock('clean');
    r.tour = null;
    if (s.day + 1 < s.tours.length) r.screen = 'between_tours';
    else this.finishStage();
    this.save();
  },

  /* ================= Перерыв между днями ================= */
  breakAction(kind) {
    const r = this.run;
    if (r.screen !== 'between_tours' || r.pick) return;
    if (kind === 'sleep') this.heal(META.sleepHeal);
    else if (kind === 'templates') r.nextDayFocus = 1;
    else { r.pick = { kind: 'remove', then: 'day' }; this.save(); return; }
    this.nextDay();
  },
  nextDay() { this.run.stage.day++; this.startTour(); },

  /* ================= Выбор карты (удаление / сброс) ================= */
  pickList() {
    const r = this.run;
    if (r.pick.kind === 'discard') return r.tour.hand.map(u => cardOf(r, u));
    return r.deck.slice().sort((a, b) => (CARDS[b.id].type === 'CURSE') - (CARDS[a.id].type === 'CURSE') || CARDS[a.id].type.localeCompare(CARDS[b.id].type));
  },
  resolvePick(uid) {
    const r = this.run, p = r.pick;
    if (!p) return;
    if (uid === null && p.kind === 'discard') return;
    if (uid !== null && !this.pickList().some(c => c.uid === uid)) return;
    r.pick = null;
    if (p.kind === 'discard') {
      r.tour.hand = r.tour.hand.filter(u => u !== uid);
      delete r.tour.held[uid];
      this.draw(p.draw);
      r.tour.discard.push(uid);
    } else if (uid !== null) this.removeCard(uid);
    if (p.then === 'day') this.nextDay();
    else if (p.then === 'next') this.nextStage();
    this.save();
  },

  /* ================= Итоги этапа ================= */
  finishStage() {
    const r = this.run, s = r.stage, def = this.stageDef();
    const total = s.scores.reduce((a, b) => a + b, 0);
    const official = def.kind === 'official';
    if (official) {
      r.standings = buildStandings(r, def.band);
      r.standings.title = def.name;
      if (r.standings.place === 1) this.unlock('first');
    }
    if (official && total < s.thr.pass) { this.gameOver(`${def.name}: ${total} баллов при проходном ${s.thr.pass}.`); return; }
    const skill = total >= s.thr.skill, artifact = total >= s.thr.artifact;
    const medal = !official ? null : artifact ? 'gold' : skill ? 'silver' : 'bronze';
    if (official) {
      if (r.mental <= 15) this.unlock('edge');
      if (s.lastTurnPass) this.unlock('lastturn');
      if (s.scores.length > 1 && s.scores[0] < s.thr.pass / s.scores.length * 0.75) this.unlock('comeback');
      if (def.olympiad === 'respa' && medal !== 'bronze') this.unlock('respa');
      if (['rayon', 'oblast', 'izho', 'ioi'].includes(def.olympiad)) this.unlock(def.olympiad);
      if (def.olympiad === 'rayon') this.addTotal('styles', r.style);
      if (r.deck.length <= 12) this.unlock('minimal');
      r.medals.push({ id: def.olympiad, medal, total, place: r.standings.place, size: r.standings.size });
      if (r.medals.filter(m => m.medal === 'gold').length >= 3) this.unlock('gold3');
      r.base += 1;
      this.fx.push({ type: 'medal', medal }, { type: 'confetti' });
    }
    this.heal((official ? META.officialHeal : META.trainingHeal) + modSum(r, 'stageHeal'));
    const left = Object.keys(ARTIFACTS).filter(a => !r.artifacts.includes(a));
    r.reward = {
      total, medal, scores: s.scores, thr: s.thr, official,
      skillPicks: skill ? (TRAINING_FORMATS[s.format].skillPicks || 1) : 0, used: [],
      cards: skill ? rollRewardCards(r, def.band, 3 + modSum(r, 'rewardCards')) : [],
      upgrades: skill ? rShuffle(r, this.upgradable()).slice(0, 3).map(c => c.uid) : [],
      artifacts: artifact ? rShuffle(r, left).slice(0, 2) : [],
      artifactDone: !artifact || !left.length,
    };
    if (artifact && !left.length) this.heal(10);   // все реликвии собраны: вместо выбора — отдых
    if (r.stageIdx === this.stages.length - 1) { this.victory(); return; }
    r.screen = 'stage_reward';
  },
  takeSkill(kind, value) {
    const r = this.run, w = r.reward;
    if (r.screen !== 'stage_reward' || w.skillPicks < 1 || w.used.includes(kind)) return;
    if (kind === 'tier' && !r.tierCooldown) { r.base += 1; r.tierCooldown = META.tierCooldown + 1; }
    else if (kind === 'card' && w.cards.includes(value)) this.addCard(value);
    else if (kind === 'upgrade' && w.upgrades.includes(value)) this.upgradeCard(cardOf(r, value));
    else return;
    w.used.push(kind); w.skillPicks--;
    this.save();
  },
  takeArtifact(id) {
    const w = this.run.reward;
    if (this.run.screen !== 'stage_reward' || w.artifactDone || !w.artifacts.includes(id)) return;
    this.addArtifact(id);
    w.artifactDone = true;
    this.save();
  },
  nextStage() {
    const r = this.run;
    r.stageIdx++;
    r.tierCooldown = Math.max(0, r.tierCooldown - 1);
    r.stage = null; r.reward = null; r.tour = null; r.screen = 'prep';
    if (this.stageDef().kind === 'training' && rngNext(r) < META.eventChance) {
      let id = rInt(r, 0, EVENTS.length - 1);
      if (id === r.lastEvent) id = (id + 1) % EVENTS.length;
      r.lastEvent = id;
      r.event = { id, result: null };
    }
    this.save();
  },

  /* ================= Финал ================= */
  checkDeath(reason) {
    if (this.run.mental > 0) return false;
    this.gameOver(reason);
    return true;
  },
  finalScore() {
    const r = this.run;
    const mul = DIFFICULTIES[r.mode].scoreMul + Object.keys(MODIFIERS).reduce((a, k) => a + (r.mods[k] ? MODIFIERS[k].scoreMul : 0), 0);
    const medals = r.medals.reduce((a, m) => a + { gold: 500, silver: 300, bronze: 150 }[m.medal], 0);
    return Math.round((r.stats.score + medals) * mul);
  },
  finish(screen, reason) {
    const r = this.run;
    r.screen = screen; r.reason = reason; r.pick = null; r.final = this.finalScore();
    const best = Store.get(META.bestKey, 0);
    r.record = r.final > best;
    if (r.record) Store.set(META.bestKey, r.final);
    Store.del(META.saveKey);
  },
  gameOver(reason) { if (this.run.mental <= 0) this.unlock('burnout'); this.finish('gameover', reason); },
  victory() {
    if (this.run.mode === 'realism') this.unlock('realism');
    if (Object.keys(MODIFIERS).every(k => this.run.mods[k])) this.unlock('allmods');
    this.fx.push({ type: 'confetti' }); this.finish('victory', this.stageDef().name + ' пройдена!');
  },
};
Engine.loadProfile();
