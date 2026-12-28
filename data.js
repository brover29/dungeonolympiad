/* =====================================================================
   data.js — ВЕСЬ КОНТЕНТ ИГРЫ. Главный файл для расширений.
   Чтобы добавить карту / задачу / артефакт / событие — допишите объект
   в нужный словарь. Поля карт описаны перед CARDS.
   ===================================================================== */
'use strict';

const META = {
  title: 'DOI',
  subtitle: 'Dungeon Olympiad in Informatics',
  saveKey: 'doi_roguelike_save_v4',
  achKey: 'doi_roguelike_ach_v4',
  bestKey: 'doi_roguelike_best_v4',

  turnsPerTour: 9,
  contestMinutes: 300,
  focusPerTurn: 3,
  startHand: 5,
  handLimit: 8,
  drawPerTurn: 1,
  startBaseTier: 1,
  trainingsPerOlympiad: 4,

  typeCode: 8,            // прогресс базового действия «Набрать код»
  bugChance: 0.30,        // шанс провала посылки за каждый баг
  bugChanceMax: 0.88,
  failDamage: 10,
  waShare: 0.60,          // доля WA среди провалов, остальное TLE

  trainingHeal: 6,
  officialHeal: 10,
  restHeal: 25,
  sleepHeal: 22,
  fatigue: [0, 0, 0, 0, 1, 1, 2, 2, 3],  // усталость: потеря Менталки в конце каждого хода
  tierCooldown: 2,        // после награды «+1 Tier» она недоступна столько этапов
  firstAcHeal: 1,         // первый AC на задаче: немного Менталки и карта
  maxUpgrade: 2,
  eventChance: 0.35,
};

/* Сколько баллов от «ожидаемого результата» нужно набрать на каждый порог */
const THRESHOLDS = { pass: 0.70, skill: 0.90, artifact: 1.10 };

const TAGS = {
  greedy: 'greedy', binsearch: 'binsearch', dp: 'dp', graphs: 'graphs',
  ds: 'ds', math: 'math', constructive: 'constructive', trees: 'trees',
};

/* ---------- Карьера ---------- */
const MAIN_OLYMPIADS = [
  { id: 'rayon',  name: 'Районная олимпиада',            prep: 'Сборы перед Районкой', days: 2, lo: 2,  hi: 6,  subs: [5, 5] },
  { id: 'oblast', name: 'Областная олимпиада',           prep: 'Сборы перед Областью', days: 2, lo: 4,  hi: 10, subs: [5, 6] },
  { id: 'respa',  name: 'Республиканская олимпиада',     prep: 'Сборы перед Респой',   days: 2, lo: 6,  hi: 13, subs: [6, 7] },
  { id: 'izho',   name: 'Жаутыковская олимпиада (IZhO)', prep: 'Сборы перед IZhO',     days: 2, lo: 8,  hi: 15, subs: [6, 7] },
  { id: 'sel1',   name: 'Отбор на IOI: 1-й этап',        prep: 'Подготовка к отбору',  days: 4, lo: 10, hi: 17, subs: [7, 7] },
  { id: 'sel2',   name: 'Отбор на IOI: финал',           prep: 'Подготовка к финалу отбора', days: 2, lo: 11, hi: 19, subs: [7, 8] },
  { id: 'ioi',    name: 'Международная олимпиада (IOI)', prep: 'Национальные сборы',   days: 2, lo: 12, hi: 20, subs: [7, 8] },
];

/* Автогенератор: перед каждой олимпиадой — N тренировок, сложность растёт плавно */
function buildStagesList(modeId) {
  const list = [];
  const count = DIFFICULTIES[modeId].olympiads;
  let prev = { lo: 1, hi: 4, subs: [4, 4] };
  MAIN_OLYMPIADS.slice(0, count).forEach((o, band) => {
    const n = META.trainingsPerOlympiad;
    for (let k = 1; k <= n; k++) {
      const f = k / (n + 1);
      list.push({
        kind: 'training', band, olympiad: o.id, k, days: 1,
        name: `${o.prep}: тур ${k}/${n}`,
        lo: Math.round(prev.lo + (o.lo - prev.lo) * f),
        hi: Math.round(prev.hi + (o.hi - prev.hi) * f),
        subs: k > n / 2 ? o.subs : prev.subs,
      });
    }
    list.push({ kind: 'official', band, olympiad: o.id, days: o.days, name: o.name, lo: o.lo, hi: o.hi, subs: o.subs });
    prev = o;
  });
  return list;
}

/* ---------- Режимы и модификаторы ---------- */
const DIFFICULTIES = {
  base:    { name: 'Базовый',     olympiads: 3, mental: 100, thr: 1.00, extraSuspects: 0, hiddenPass: false, scoreMul: 1,
             desc: 'Три олимпиады, финал — Респа. 15 этапов.' },
  hard:    { name: 'Хард',        olympiads: 7, mental: 95,  thr: 0.98, extraSuspects: 0, hiddenPass: false, scoreMul: 1.5,
             desc: 'Весь путь до IOI. 35 этапов, Менталка 95.' },
  realism: { name: 'Реализм IOI', olympiads: 7, mental: 90,  thr: 1.00, extraSuspects: 1, hiddenPass: true,  scoreMul: 2,
             desc: 'Путь до IOI, проходной скрыт, подозреваемых тегов больше, Менталка 90.' },
};
const MODIFIERS = {
  hidden:      { name: 'Скрытый порог',       desc: 'Проходной балл показывается как ???.', scoreMul: 0.15 },
  strict:      { name: 'Жёсткий чекер',       desc: 'TLE наносит на 5 урона больше.', scoreMul: 0.15 },
  competition: { name: 'Высокая конкуренция', desc: 'Все пороги выше на 7%.', scoreMul: 0.25 },
};

/* ---------- Стиль участника (выбирается в начале забега) ---------- */
const STYLES = {
  coder:    { name: 'Кодер',        desc: '«Набрать код» даёт на 4 прогресса больше. В колоде лишний «Быстрый прототип».',
              mods: { typeCode: 4 }, extra: ['prototype'] },
  theorist: { name: 'Теоретик',     desc: 'На старте каждого тура раскрыт 1 тег задачи B. В колоде лишняя гипотеза «Бинпоиск».',
              mods: { taskBReveal: 1 }, extra: ['h_binsearch'] },
  tester:   { name: 'Тестировщик',  desc: 'Проваленный Submit бьёт на 3 слабее. В колоде «Стресс-тестирование».',
              mods: { failDamage: -3 }, extra: ['stress'] },
};

/* ---------- Форматы тренировок (выбор пути перед каждым туром сборов) ---------- */
const TRAINING_FORMATS = {
  normal: { name: 'Обычный тур',  desc: 'Стандартная тренировка: награды за пороги навыка и артефакта.' },
  div1:   { name: 'Контест Div. 1', tier: 1, thr: 1.05, skillPicks: 2,
            desc: 'Сабтаски на 1 Tier сложнее, а пороги рассчитаны на сильных участников. Зато за порог навыка — две награды разного вида.' },
  rest:   { name: 'Выходной', skip: true,
            desc: `Пропустить тур: +${25} Менталки и убрать одну карту из колоды. Наград не будет.` },
};

/* ---------- КАРТЫ ----------
   type      IDEA | CODE | DEBUG | STATE | CURSE
   rar       'c' обычная, 'u' необычная, 'r' редкая, 'x' не выпадает в наградах
   cost, tier, progress, bugs — базовые числа
   tag + hypothesis:true + hit/miss   — проверка гипотезы
   tag + tagBonus                     — бонус, если тег УЖЕ раскрыт
   reveal: N | 'all'                  — разведка тегов
   held {progress,max}                — рост за каждый ход в руке
   perHand {type,progress}            — рост от карт типа в руке
   bigHand {min,tier,progress}        — бонус при большой руке
   onTraining / onOfficial {tier,progress}
   fresh {tier,progress}              — бонус, если на задаче ещё нет AC
   debug, shield, noBugs, lose, nextFocus
   heal, healPerHand, draw, focus, tourTier, permTier, revealTour,
   mental (потеря), addCurse, discardOne
   exhaust — раз за тур, once — раз за забег, global — не требует задачи   */
const CARDS = {
  /* --- IDEA: разведка --- */
  analyze:   { name: 'Анализ ограничений', type: 'IDEA', rar: 'c', cost: 1, tier: 2, progress: 8, reveal: 1, desc: 'Раскрывает 1 тег задачи.' },
  samples:   { name: 'Разбор примеров вручную', type: 'IDEA', rar: 'c', cost: 1, tier: 1, progress: 6, reveal: 1, draw: 1, desc: 'Раскрывает 1 тег и добирает карту.' },
  reduce:    { name: 'Сведение к известной задаче', type: 'IDEA', rar: 'u', cost: 2, tier: 4, progress: 20, reveal: 'all', desc: 'Раскрывает все теги задачи.' },
  /* --- IDEA: гипотезы --- */
  h_greedy:  { name: 'Жадная гипотеза', type: 'IDEA', rar: 'c', cost: 1, tier: 1, tag: 'greedy', hypothesis: true, hit: { tier: 3, progress: 30 }, miss: { progress: 6 } },
  h_binsearch:{ name: 'Бинпоиск по ответу', type: 'IDEA', rar: 'c', cost: 1, tier: 1, tag: 'binsearch', hypothesis: true, hit: { tier: 3, progress: 30 }, miss: { progress: 6 } },
  h_dp:      { name: 'Динамика', type: 'IDEA', rar: 'c', cost: 1, tier: 1, tag: 'dp', hypothesis: true, hit: { tier: 3, progress: 30 }, miss: { progress: 6 } },
  h_flow:    { name: 'Потоки и кратчайшие пути', type: 'IDEA', rar: 'u', cost: 1, tier: 2, tag: 'graphs', hypothesis: true, hit: { tier: 3, progress: 38 }, miss: { progress: 6 } },
  h_math:    { name: 'Теория чисел', type: 'IDEA', rar: 'u', cost: 1, tier: 2, tag: 'math', hypothesis: true, hit: { tier: 3, progress: 38 }, miss: { progress: 6 } },
  h_lca:     { name: 'Переподвешивание и LCA', type: 'IDEA', rar: 'u', cost: 1, tier: 2, tag: 'trees', hypothesis: true, hit: { tier: 3, progress: 38 }, miss: { progress: 6 } },
  h_offline: { name: 'Офлайн-запросы', type: 'IDEA', rar: 'u', cost: 1, tier: 2, tag: 'ds', hypothesis: true, hit: { tier: 3, progress: 38 }, miss: { progress: 6 } },
  h_invariant:{ name: 'Ищем инвариант', type: 'IDEA', rar: 'u', cost: 1, tier: 2, tag: 'constructive', hypothesis: true, hit: { tier: 3, progress: 38 }, miss: { progress: 6 } },
  /* --- IDEA: стратегия --- */
  board:     { name: 'План на доске', type: 'IDEA', rar: 'c', cost: 1, tier: 2, progress: 14, bigHand: { min: 5, tier: 2, progress: 16 }, desc: 'Если в руке 5+ карт: ещё +2 Tier и +16 прогресса.' },
  coach:     { name: 'Разбор с тренером', type: 'IDEA', rar: 'c', cost: 1, tier: 2, progress: 16, onTraining: { tier: 2, progress: 18 }, desc: 'На тренировке: ещё +2 Tier и +18 прогресса.' },
  notes:     { name: 'Конспект со сборов', type: 'IDEA', rar: 'u', cost: 1, tier: 2, progress: 14, onOfficial: { tier: 3, progress: 24 }, desc: 'На официальной олимпиаде: ещё +3 Tier и +24 прогресса.' },
  archive:   { name: 'Прорешивание архива', type: 'IDEA', rar: 'r', cost: 2, global: true, tourTier: 2, exhaust: true, desc: '+2 к Базовому Tier до конца тура.' },
  insight:   { name: 'Озарение на доске', type: 'IDEA', rar: 'r', cost: 2, tier: 7, progress: 40, exhaust: true, desc: 'Высокий Tier одной картой.' },
  upsolve:   { name: 'Вечернее дорешивание', type: 'IDEA', rar: 'u', cost: 1, tier: 3, held: { tierEvery: 2, progress: 6, max: 36 }, progress: 8, desc: 'Каждый ход в руке: +6 прогресса; каждые 2 хода: +1 Tier (до +3).' },

  /* --- CODE: базовые --- */
  brute:     { name: 'Перебор', type: 'CODE', rar: 'c', cost: 1, tier: 1, progress: 18, desc: 'Надёжно и просто.' },
  prototype: { name: 'Быстрый прототип', type: 'CODE', rar: 'c', cost: 1, tier: 2, progress: 28, bugs: 1, desc: 'Быстро, но с багом.' },
  subtask:   { name: 'Охота за частичками', type: 'CODE', rar: 'c', cost: 1, tier: 2, progress: 16, fresh: { progress: 18 }, desc: 'Если на задаче ещё нет AC: ещё +18 прогресса.' },
  refactor:  { name: 'Рефакторинг', type: 'CODE', rar: 'c', cost: 1, tier: 2, progress: 20, debug: 1, desc: 'Заодно снимает 1 баг.' },
  copypaste: { name: 'Копипаста из прошлой посылки', type: 'CODE', rar: 'u', cost: 0, tier: 1, progress: 4, perSolved: { progress: 7, max: 42 }, exhaust: true, desc: '+7 прогресса за каждый AC этого тура (до +42).' },
  /* --- CODE: синергии --- */
  delayed:   { name: 'Отложенная оптимизация', type: 'CODE', rar: 'u', cost: 1, tier: 3, progress: 14, held: { progress: 10, max: 60 }, desc: '+10 прогресса за каждый ход в руке (до +60).' },
  combo:     { name: 'Комбо-решение', type: 'CODE', rar: 'u', cost: 2, tier: 4, progress: 34, bugs: 1, perHand: { type: 'IDEA', progress: 13 }, desc: '+13 прогресса за каждую карту IDEA в руке.' },
  allin:     { name: 'Ва-банк ради порога', type: 'CODE', rar: 'u', cost: 1, tier: 4, progress: 56, bugs: 2, mental: 6, desc: 'Стоит 6 Менталки.' },
  random:    { name: 'Рандом с отсечением', type: 'CODE', rar: 'u', cost: 1, tier: 1, progress: 30, bugs: 1, gamble: 6, desc: 'Ещё от 0 до 6 Tier — как повезёт.' },
  /* --- CODE: алгоритмы --- */
  fenwick:   { name: 'Дерево Фенвика', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'ds', tagBonus: { tier: 2, progress: 16 } },
  bitmask:   { name: 'Динамика по маскам', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'dp', tagBonus: { tier: 2, progress: 16 } },
  sieve:     { name: 'Решето и комбинаторика', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'math', tagBonus: { tier: 2, progress: 16 } },
  scanline:  { name: 'Сортировка и сканлайн', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'greedy', tagBonus: { tier: 2, progress: 16 } },
  segtree:   { name: 'ДО с ленивым проталкиванием', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'ds', tagBonus: { tier: 2, progress: 34 } },
  dijkstra:  { name: 'Дейкстра с кучей', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'graphs', tagBonus: { tier: 2, progress: 34 } },
  parallel:  { name: 'Параллельный бинпоиск', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'binsearch', tagBonus: { tier: 2, progress: 34 } },
  builder:   { name: 'Конструкция от ответа', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'constructive', tagBonus: { tier: 2, progress: 34 } },
  cht:       { name: 'Convex Hull Trick', type: 'CODE', rar: 'r', cost: 2, tier: 6, progress: 58, bugs: 1, tag: 'dp', tagBonus: { tier: 2, progress: 40 } },
  hld:       { name: 'Heavy-Light Decomposition', type: 'CODE', rar: 'r', cost: 3, tier: 7, progress: 96, bugs: 2, tag: 'trees', tagBonus: { tier: 2, progress: 50 } },
  centroid:  { name: 'Центроидная декомпозиция', type: 'CODE', rar: 'r', cost: 3, tier: 7, progress: 88, bugs: 1, tag: 'trees', tagBonus: { tier: 2, progress: 50 } },
  ntt:       { name: 'NTT', type: 'CODE', rar: 'r', cost: 3, tier: 8, progress: 92, bugs: 2, tag: 'math', tagBonus: { tier: 2, progress: 50 } },
  timbuk:    { name: 'Вылизанный код из тимбука', type: 'CODE', rar: 'r', cost: 2, tier: 5, progress: 66, desc: 'Без единого бага.' },

  /* --- DEBUG --- */
  runsample: { name: 'Прогон на семплах', type: 'DEBUG', rar: 'c', cost: 1, debug: 1, draw: 1, progress: 4, desc: 'Снимает 1 баг и добирает карту.' },
  stress:    { name: 'Стресс-тестирование', type: 'DEBUG', rar: 'u', cost: 2, debug: 3, shield: true, progress: 16, desc: 'Снимает до 3 багов. Следующая посылка по задаче не получит WA.' },
  cold:      { name: 'Холодный расчёт', type: 'DEBUG', rar: 'u', cost: 1, debug: 2, nextFocus: 1, desc: 'Снимает 2 бага. +1 Фокус на следующий ход.' },
  asserts:   { name: 'Ассерты везде', type: 'DEBUG', rar: 'u', cost: 1, debug: 1, noBugs: 3, desc: 'Снимает 1 баг. Следующие 3 карты CODE на этой задаче — без багов.' },
  rollback:  { name: 'Откат к рабочей версии', type: 'DEBUG', rar: 'c', cost: 0, debug: 9, lose: 14, desc: 'Снимает все баги, но теряется 14 прогресса.' },

  /* --- STATE --- */
  breath:    { name: 'Глубокий вдох', type: 'STATE', rar: 'c', cost: 1, global: true, heal: 7, exhaust: true, desc: '+7 Менталки.' },
  meditate:  { name: 'Медитация над условием', type: 'STATE', rar: 'u', cost: 1, global: true, healPerHand: 2, exhaust: true, desc: '+2 Менталки за каждую карту в руке.' },
  context:   { name: 'Переключение контекста', type: 'STATE', rar: 'c', cost: 0, global: true, discardOne: true, draw: 2, exhaust: true, desc: 'Сбросить проклятие или карту на выбор и добрать 2.' },
  energy:    { name: 'Банка энергетика', type: 'STATE', rar: 'c', cost: 0, global: true, focus: 2, addCurse: 'absent', exhaust: true, desc: '+2 Фокуса. В сброс уходит проклятие «Рассеянность».' },
  checklist: { name: 'Чек-лист тайм-менеджмента', type: 'STATE', rar: 'u', cost: 1, global: true, draw: 3, desc: 'Добрать 3 карты.' },
  secondwind:{ name: 'Второе дыхание', type: 'STATE', rar: 'u', cost: 0, global: true, heal: 4, focus: 1, lowMental: { below: 50, focus: 1, heal: 6 }, exhaust: true, desc: '+1 Фокус и +4 Менталки. Если Менталка ниже 50: ещё +1 Фокус и +6.' },
  editorial: { name: 'Разбор эдиториала', type: 'STATE', rar: 'r', cost: 2, global: true, permTier: 1, revealTour: true, once: true, desc: 'Навсегда +1 Базовый Tier. Раскрывает все теги тура. Карта исчезает.' },

  /* --- CURSE --- */
  offbyone:  { name: 'Баг с индексацией (0/1)', type: 'CURSE', rar: 'x', cost: 1, global: true, desc: 'Пока в руке, карты CODE дают +1 баг. Сыграть — убрать навсегда.' },
  absent:    { name: 'Рассеянность', type: 'CURSE', rar: 'x', cost: 1, global: true, desc: 'Занимает место в руке. Сыграть — убрать навсегда.' },
  impostor:  { name: 'Синдром самозванца', type: 'CURSE', rar: 'x', cost: 1, global: true, desc: 'Пока в руке, проваленный Submit бьёт на 4 сильнее. Сыграть — убрать навсегда.' },
};

const STARTER_DECK = ['brute', 'brute', 'brute', 'prototype', 'prototype', 'analyze', 'samples',
                      'h_greedy', 'h_dp', 'runsample', 'runsample', 'breath'];

/* ---------- АРТЕФАКТЫ ---------- mods суммируются функцией modSum() в mechanics.js */
const ARTIFACTS = {
  clrs:     { name: 'Книга Кормена (CLRS)', icon: '📕', desc: '+2 к Базовому Tier.', mods: { baseTier: 2 } },
  qoj:      { name: 'Аккаунт на QOJ и CSES', icon: '🌐', desc: '+1 к Базовому Tier и +1 Tier картам IDEA.', mods: { baseTier: 1, ideaTier: 1 } },
  monitor:  { name: 'Второй монитор', icon: '🖥️', desc: 'Лимит руки 10, старт тура с 6 картами.', mods: { handLimit: 2, startHand: 1 } },
  notebook: { name: 'Тетрадь со сборов', icon: '📓', desc: 'Пороги навыка и артефакта ниже на 12%.', mods: { rewardThr: -0.12 } },
  thermos:  { name: 'Термос с чаем', icon: '🍵', desc: 'Переносит 1 неизрасходованный Фокус на следующий ход.', mods: { carryFocus: 1 } },
  o3:       { name: '#pragma GCC optimize("O3")', icon: '⚡', desc: '45% шанс превратить TLE в AC.', mods: { tleSave: 0.45 } },
  fastio:   { name: 'Шаблон Fast I/O', icon: '⏩', desc: 'Первая карта каждого тура дешевле на 1.', mods: { firstDiscount: 1 } },
  duck:     { name: 'Резиновая уточка', icon: '🦆', desc: 'Раз за тур блокирует урон от проваленного Submit.', mods: { blockFail: 1 } },
  chat:     { name: 'Чат олимпиадников', icon: '💬', desc: 'Показывает скрытый порог с точностью ±20. Менталка после каждого этапа +3.', mods: { thrRange: 1, stageHeal: 3 } },
  keyboard: { name: 'Механическая клавиатура', icon: '⌨️', desc: '+6 прогресса картам CODE.', mods: { codeProgress: 6 } },
  teambook: { name: 'Проверенный Тимбук', icon: '📘', desc: 'На старте тура: 1 тег задачи A раскрыт, +14 прогресса на ней.', mods: { taskAReveal: 1, taskAProgress: 14 } },
  headphones:{ name: 'Наушники с шумодавом', icon: '🎧', desc: 'Проваленный Submit бьёт на 3 слабее.', mods: { failDamage: -3 } },
  coffee:   { name: 'Кофемашина', icon: '☕', desc: '+2 Фокуса на первом ходу тура.', mods: { firstTurnFocus: 2 } },
  hourglass:{ name: 'Песочные часы', icon: '⏳', desc: '+2 Фокуса на последнем ходу тура.', mods: { lastTurnFocus: 2 } },
  tagbook:  { name: 'Справочник по тегам', icon: '🏷️', desc: 'Попадание гипотезы добирает карту.', mods: { hitDraw: 1 } },
  gym:      { name: 'Абонемент в Gym', icon: '🏋️', desc: 'В наградах на выбор 5 карт вместо 3.', mods: { rewardCards: 2 } },
  gitstash: { name: 'git stash', icon: '🗃️', desc: 'Первая карта CODE каждого хода даёт на 1 баг меньше.', mods: { firstCodeBug: 1 } },
  shirt:    { name: 'Счастливая футболка', icon: '👕', desc: 'Каждый баг даёт 22% провала вместо 30%.', mods: { bugChance: -0.08 } },
  mascot:   { name: 'Плюшевый маскот', icon: '🧸', desc: '+15 к максимуму Менталки, сразу лечит 15.', mods: { maxMental: 15 } },
  linter:   { name: 'Строгий линтер', icon: '🧹', desc: 'Карты DEBUG снимают на 1 баг больше и дают +8 прогресса.', mods: { debugBonus: 1, debugProgress: 8 } },
};

/* ---------- ПУЛ ЗАДАЧ ---------- band: диапазон олимпиад 0…6; coffin — «гроб» */
const TASKS_POOL = [
  { name: 'Школьная столовая', tags: ['greedy', 'math'], band: [0, 1], text: 'Раздать подносы так, чтобы очередь дошла до котлет до звонка.' },
  { name: 'Автобусные билеты', tags: ['math', 'dp'], band: [0, 1], text: 'Сосчитать счастливые билеты, пока контролёр не дошёл до вас.' },
  { name: 'Забор вокруг стадиона', tags: ['greedy', 'constructive'], band: [0, 2], text: 'Покрасить доски двумя цветами за минимум подходов.' },
  { name: 'Потерянный звонок', tags: ['binsearch', 'greedy'], band: [0, 2], text: 'Найти минуту, на которой урок закончился раньше срока.' },
  { name: 'Лестница на пятый этаж', tags: ['dp', 'math'], band: [0, 1], text: 'Число способов подняться, если лифт занят старшеклассниками.' },
  { name: 'Шкафчики в раздевалке', tags: ['ds', 'constructive'], band: [0, 2], text: 'Открывать и закрывать дверцы по запросам дежурного.' },
  { name: 'Дорога до школы', tags: ['graphs', 'binsearch'], band: [0, 2], text: 'Кратчайший путь по гололёду с ограничением на число падений.' },
  { name: 'Генеалогия класса', tags: ['trees', 'dp'], band: [0, 3], text: 'Выяснить, кто кому двоюродный, не поссорив родителей.' },
  { name: 'Караван и оазисы', tags: ['graphs', 'greedy'], band: [1, 3], text: 'Дойти до последнего оазиса, не выпив всю воду.' },
  { name: 'Тюбетейки', tags: ['constructive', 'math'], band: [1, 3], text: 'Построить узор, в котором нет двух одинаковых соседей.' },
  { name: 'Электрички', tags: ['ds', 'binsearch'], band: [1, 4], text: 'Отвечать, какая электричка догонит вашу к моменту T.' },
  { name: 'Степной телеграф', tags: ['trees', 'graphs'], band: [1, 4], text: 'Протянуть провода между юртами минимальной ценой.' },
  { name: 'Весы без гирь', tags: ['binsearch', 'math'], band: [1, 4], text: 'Угадать массу, задавая как можно меньше вопросов.' },
  { name: 'Базар в воскресенье', tags: ['dp', 'greedy'], band: [1, 4], text: 'Купить всё по списку, торгуясь не более K раз.' },
  { name: 'Перестановка парт', tags: ['constructive', 'ds'], band: [2, 5], text: 'Отсортировать ряд, меняя местами только соседние блоки.' },
  { name: 'Ледник', tags: ['ds', 'dp'], band: [2, 5], text: 'Лёд тает на отрезках, а запросы всё прибывают.' },
  { name: 'Метро без карты', tags: ['graphs', 'constructive'], band: [2, 5], text: 'Восстановить схему по расстояниям между станциями.' },
  { name: 'Беркутчи', tags: ['trees', 'ds'], band: [2, 5], text: 'Беркут летает по дереву и просит максимум на пути.' },
  { name: 'Простая сумма', tags: ['math', 'binsearch'], band: [2, 6], text: 'Название врёт. Модуль 998244353.' },
  { name: 'Космодром', tags: ['dp', 'graphs'], band: [3, 6], text: 'Запустить максимум ракет, если окна старта пересекаются.' },
  { name: 'Архив библиотекаря', tags: ['ds', 'trees'], band: [3, 6], text: 'Персистентные полки: вернуть библиотеку в состояние вторника.' },
  { name: 'Две столицы', tags: ['graphs', 'trees'], band: [3, 6], text: 'Разделить страну на две связные половины равного веса.' },
  { name: 'Ткацкий станок', tags: ['constructive', 'dp'], band: [3, 6], text: 'Соткать ковёр, у которого каждая строка уникальна.' },
  { name: 'Горнолыжный трамплин', tags: ['greedy', 'ds'], band: [3, 6], text: 'Расставить судей так, чтобы никто не спорил о дальности.' },
  { name: 'Маяки', tags: ['binsearch', 'graphs'], band: [4, 6], text: 'Минимальный радиус света, при котором корабли не заблудятся.' },
  /* «Гробы»: 3 тега, всегда с пассивкой босса */
  { name: 'Проклятие председателя жюри', tags: ['dp', 'ds', 'math'], band: [0, 6], coffin: true, text: 'Условие на три страницы, последняя утеряна.' },
  { name: 'Задача, которую никто не сдал', tags: ['trees', 'ds', 'constructive'], band: [1, 6], coffin: true, text: 'В прошлом году максимум по ней был 11 баллов.' },
  { name: 'Лабиринт чекера', tags: ['graphs', 'binsearch', 'constructive'], band: [1, 6], coffin: true, text: 'Чекер отвечает правду, но не всю.' },
  { name: 'Бесконечный турнир', tags: ['greedy', 'math', 'dp'], band: [2, 6], coffin: true, text: 'Посчитать исходы турнира, который ещё не закончился.' },
  { name: 'Дерево на дереве', tags: ['trees', 'dp', 'graphs'], band: [3, 6], coffin: true, text: 'Каждая вершина — тоже дерево. Да, рекурсивно.' },
];

/* ---------- СОБЫТИЯ между этапами ----------
   effects: heal, base, card(случайная), upgrade, curse, removeCard, artifact, maxMental, chance  */
const EVENTS = [
  { name: 'Ночной созвон', text: 'Друзья зовут дорешивать вчерашний контест до трёх ночи.', options: [
    { label: 'Дорешивать до конца', hint: '−12 Менталки, улучшить случайную карту', effects: { heal: -12, upgrade: 1 } },
    { label: 'Лечь спать', hint: '+8 Менталки', effects: { heal: 8 } } ] },
  { name: 'Чужой шаблон', text: 'В чате скинули шаблон на две тысячи строк. Половина комментариев на китайском.', options: [
    { label: 'Взять как есть', hint: 'Редкая карта и проклятие «Баг с индексацией»', effects: { card: 'r', curse: 'offbyone' } },
    { label: 'Написать свой', hint: '−5 Менталки, случайная карта', effects: { heal: -5, card: 'u' } } ] },
  { name: 'Контрольная по физике', text: 'Завтра. Вы узнали об этом только что.', options: [
    { label: 'Готовиться', hint: '−8 Менталки', effects: { heal: -8 } },
    { label: 'Прогулять ради сборов', hint: 'Обычная карта и «Рассеянность»', effects: { card: 'c', curse: 'absent' } } ] },
  { name: 'Лекция бывшего призёра IOI', text: 'Он обещает уложиться в час. Идёт третий.', options: [
    { label: 'Слушать до конца', hint: '−15 Менталки, +1 Базовый Tier', effects: { heal: -15, base: 1 } },
    { label: 'Подойти после с вопросом', hint: 'Необычная карта', effects: { card: 'u' } } ] },
  { name: 'Чистка заметок', text: 'Папка «алгосы_новое_финал_2» занимает 4 гигабайта.', options: [
    { label: 'Навести порядок', hint: 'Убрать карту из колоды', effects: { removeCard: 1 } },
    { label: 'Поискать сокровища', hint: '50%: улучшить карту, иначе −6 Менталки', effects: { chance: 0.5, win: { upgrade: 1 }, lose: { heal: -6 } } } ] },
  { name: 'Рейтинговый раунд', text: 'Старт через пять минут, а рейтинг давно просит приключений.', options: [
    { label: 'Участвовать', hint: '55%: +1 Базовый Tier, иначе −14 Менталки', effects: { chance: 0.55, win: { base: 1 }, lose: { heal: -14 } } },
    { label: 'Смотреть стрим с раунда', hint: '+5 Менталки', effects: { heal: 5 } } ] },
  { name: 'Барахолка у общежития', text: 'Выпускник распродаёт свой олимпиадный скарб.', options: [
    { label: 'Отдать последние нервы', hint: '−20 Менталки, случайный артефакт', effects: { heal: -20, artifact: 1 } },
    { label: 'Пройти мимо', hint: 'Ничего не происходит', effects: {} } ] },
  { name: 'Сравнение с соседом', text: 'Сосед по комнате уже закрыл весь CSES. Дважды.', options: [
    { label: 'Попросить научить', hint: 'Редкая карта и «Синдром самозванца»', effects: { card: 'r', curse: 'impostor' } },
    { label: 'Идти своим темпом', hint: '+6 Менталки', effects: { heal: 6 } } ] },
];

/* ---------- ДОСТИЖЕНИЯ ---------- условия проверяет engine.js */
const ACHIEVEMENTS = {
  hundred:   { name: 'Сотка в зачёт!', desc: 'Набрать 100 баллов за одну задачу.' },
  tier15:    { name: 'Мастер алгоритмов', desc: 'Открыть на задаче Tier 15 или выше.' },
  tier20:    { name: 'Гроссмейстер Tier 20', desc: 'Открыть на задаче Tier 20.' },
  coffin:    { name: 'Гробокопатель', desc: 'Набрать 100 баллов за «гроб».' },
  relics:    { name: 'Охотник за реликвиями', desc: 'Собрать 5 артефактов за забег.' },
  comeback:  { name: 'Король камбэков', desc: 'Пройти олимпиаду после проваленного первого дня.' },
  respa:     { name: 'Призёр Респы', desc: 'Получить серебро или золото на Респе.' },
  ioi:       { name: 'Медалист IOI', desc: 'Пройти финал IOI.' },
  clean:     { name: 'Чистая работа', desc: '200+ баллов за тур без единого провала Submit.' },
  sherlock:  { name: 'Шерлок', desc: 'Вычислить тег методом исключения.' },
  edge:      { name: 'На морально-волевых', desc: 'Пройти олимпиаду с Менталкой не выше 15.' },
  perfect:   { name: 'Абсолют', desc: '300 из 300 за один тур.' },
};