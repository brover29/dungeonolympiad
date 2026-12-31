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
  totalKey: 'doi_roguelike_total_v4',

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
  pushChance: [0, 0.45, 0.28, 0.14, 0.05],  // «пихать»: шанс при нехватке 1, 2, 3, 4 Tier
  pushBug: 0.10,          // каждый баг снижает шанс пропихнуть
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
  base:    { name: 'Базовый',     olympiads: 3, mental: 100, thr: 1.03, extraSuspects: 0, hiddenPass: false, scoreMul: 1,
             desc: 'Три олимпиады, финал — Респа. 15 этапов.' },
  hard:    { name: 'Хард',        olympiads: 7, mental: 95,  thr: 1.00, extraSuspects: 0, hiddenPass: false, scoreMul: 1.5,
             desc: 'Весь путь до IOI. 35 этапов, Менталка 95.' },
  realism: { name: 'Реализм IOI', olympiads: 7, mental: 90,  thr: 1.02, extraSuspects: 1, hiddenPass: true,  scoreMul: 2,
             desc: 'Путь до IOI, все пороги скрыты, подозреваемых тегов больше, Менталка 90.' },
};
const MODIFIERS = {
  hidden:      { name: 'Скрытые пороги',      desc: 'Проход, навык и артефакт показываются как ???. Итог узнаете только после этапа.', scoreMul: 0.15 },
  strict:      { name: 'Жёсткий чекер',       desc: 'TLE наносит на 5 урона больше.', scoreMul: 0.15 },
  competition: { name: 'Высокая конкуренция', desc: 'Все пороги выше на 7%.', scoreMul: 0.25 },
};

/* ---------- Классы (выбираются в начале забега) ----------
   mods — бонусы как у артефактов, extra — лишние карты, drop — убрать из стартовой колоды,
   relic: N — случайные артефакты на старте, unlock — достижение, которое открывает класс */
const STYLES = {
  coder:    { name: 'Кодер',        desc: '«Набрать код» даёт на 4 прогресса больше. В колоде лишний «Быстрый прототип».',
              mods: { typeCode: 4 }, extra: ['prototype'] },
  theorist: { name: 'Теоретик',     desc: 'На старте каждого тура раскрыт 1 тег задачи B. В колоде лишняя гипотеза «Бинпоиск».',
              mods: { taskBReveal: 1 }, extra: ['h_binsearch'] },
  tester:   { name: 'Тестировщик',  desc: 'Баг даёт 25% провала вместо 30%, провал бьёт на 3 слабее. В колоде «Стресс-тестирование».',
              mods: { failDamage: -3, bugChance: -0.05 }, extra: ['stress'] },
  captain:  { name: 'Капитан',      desc: 'Максимум Менталки +10 и +2 Менталки после этапа. В колоде «Разбор с тренером».', unlock: 'oblast',
              mods: { maxMental: 10, stageHeal: 2 }, extra: ['coach'] },
  detective:{ name: 'Детектив',     desc: 'Подозреваемых тегов у каждой задачи на 1 меньше. В колоде «Теория чисел».', unlock: 'sherlock',
              mods: { suspects: -1 }, extra: ['h_math'] },
  sprinter: { name: 'Спидраннер',   desc: '+2 Фокуса на первом ходу тура. В колоде «Банка энергетика».', unlock: 'clean',
              mods: { firstTurnFocus: 2 }, extra: ['energy'] },
  gambler:  { name: 'Азартный',     desc: 'Баг даёт 22% провала вместо 30%, но провал бьёт на 4 сильнее. В колоде «Ва-банк» и «Рандом».', unlock: 'gamble',
              mods: { bugChance: -0.08, failDamage: 4 }, extra: ['allin', 'random'] },
  gravedigger:{ name: 'Гробовщик',  desc: 'На задачах с пассивкой босса на 15% больше прогресса. В колоде «Сведение к известной задаче».', unlock: 'coffin',
              mods: { bossProgress: 0.15 }, extra: ['reduce'] },
  minimalist:{ name: 'Минималист',  desc: 'В стартовой колоде на 2 карты меньше: нужные приходят чаще.', unlock: 'minimal',
              mods: {}, extra: [], drop: ['brute', 'breath'] },
  pusher:   { name: 'Пихатель',     desc: '+20% к шансу пропихнуть решение. В колоде «Оптимизация константы».', unlock: 'push10',
              mods: { push: 0.20 }, extra: ['constopt'] },
  collector:{ name: 'Коллекционер', desc: 'Начинает со случайным артефактом, но максимум Менталки ниже на 15.', unlock: 'relics',
              mods: { maxMental: -15 }, extra: [], relic: 1 },
  legend:   { name: 'Легенда IOI',  desc: '+1 к Базовому Tier, лимит руки 9. В колоде «Озарение на доске».', unlock: 'ioi',
              mods: { baseTier: 1, handLimit: 1 }, extra: ['insight'] },
};

/* ---------- Форматы тренировок (выбор пути перед каждым туром сборов) ---------- */
const TRAINING_FORMATS = {
  normal: { name: 'Обычный тур',  desc: 'Стандартная тренировка: награды за пороги навыка и артефакта.' },
  div1:   { name: 'Контест Div. 1', tier: 1, thr: 1.05, skillPicks: 2,
            desc: 'Сабтаски на 1 Tier сложнее, а пороги рассчитаны на сильных участников. Зато за порог навыка — две награды разного вида.' },
  rest:   { name: 'Выходной', skip: true,
            desc: `Пропустить тур: +${25} Менталки и убрать одну карту из колоды. Наград не будет.` },
};

/* ---------- Таблица результатов ----------
   Соперники вымышленные: случайное имя и буква вместо фамилии, чтобы не совпасть
   с настоящими школьниками. size — число участников, from — откуда они.
   Если from есть в names, имя берётся оттуда, иначе — казахстанское. */
const STANDINGS = {
  size: [24, 36, 48, 60, 30, 20, 80],
  letters: 'АБГДЕЖЗИКМНОРСТУШ',
  grades: [8, 9, 9, 10, 10, 10, 11, 11, 11],
  from: [
    ['Школа №3', 'Школа №7', 'Школа №12', 'Гимназия', 'Лицей', 'Сельская школа'],
    ['Северный район', 'Южный район', 'Центр', 'Заречье', 'Степной район', 'Лицей-интернат'],
    ['Астана', 'Алматы', 'Шымкент', 'Актобе', 'Караганда', 'Атырау', 'Павлодар', 'Костанай', 'Тараз', 'Кызылорда', 'Уральск', 'Актау', 'Семей', 'Туркестан', 'Талдыкорган', 'Петропавловск'],
    ['Казахстан', 'Казахстан', 'Казахстан', 'Узбекистан', 'Кыргызстан', 'Азербайджан', 'Грузия', 'Армения', 'Монголия', 'Болгария', 'Румыния', 'Сербия'],
    ['Астана', 'Алматы', 'Шымкент', 'Актобе', 'Караганда', 'Атырау', 'Кызылорда', 'Павлодар'],
    ['Астана', 'Алматы', 'Шымкент', 'Актобе', 'Караганда', 'Кызылорда'],
    ['Китай', 'Япония', 'Корея', 'США', 'Польша', 'Румыния', 'Канада', 'Индия', 'Бразилия', 'Вьетнам', 'Иран', 'Турция', 'Германия', 'Италия', 'Сингапур', 'Узбекистан', 'Сербия', 'Болгария', 'Казахстан'],
  ],
  names: {
    'Казахстан': ['Алихан', 'Нурсултан', 'Ерасыл', 'Дамир', 'Арман', 'Санжар', 'Бекзат', 'Темирлан', 'Мирас', 'Алдияр', 'Ансар', 'Диас', 'Жандос', 'Ислам', 'Олжас', 'Рамазан', 'Сырым', 'Тамерлан', 'Нурали', 'Абылай', 'Ерлан', 'Айбек', 'Адиль', 'Дияр', 'Бауыржан', 'Асылжан', 'Мансур', 'Батырхан', 'Айару', 'Аружан', 'Дана', 'Томирис', 'Аяулым', 'Жанель', 'Мадина', 'Камила', 'Инкар', 'Малика', 'Амина', 'Сабина'],
    'Узбекистан': ['Жасур', 'Бобур', 'Шахзод', 'Азизбек', 'Дилшод', 'Нодира'],
    'Кыргызстан': ['Бектур', 'Эрлан', 'Нурлан', 'Азамат', 'Айгерим', 'Чынгыз'],
    'Азербайджан': ['Эльвин', 'Рашад', 'Тураль', 'Кямран', 'Лейла', 'Орхан'],
    'Грузия': ['Георгий', 'Лука', 'Нико', 'Сандро', 'Мариам', 'Давит'],
    'Армения': ['Арам', 'Тигран', 'Давид', 'Нарек', 'Ани', 'Гор'],
    'Монголия': ['Тэмуулэн', 'Батбаяр', 'Ананд', 'Билгуун', 'Номин', 'Энхжин'],
    'Болгария': ['Иван', 'Мартин', 'Калоян', 'Виктор', 'Елена', 'Борис'],
    'Румыния': ['Андрей', 'Михай', 'Тудор', 'Раду', 'Иоана', 'Матей'],
    'Сербия': ['Никола', 'Лука', 'Милош', 'Стефан', 'Мила', 'Вук'],
    'Китай': ['Вэй', 'Цзюнь', 'Хао', 'Минцзе', 'Юйсюань', 'Линь'],
    'Япония': ['Харуки', 'Рёта', 'Кэнта', 'Юто', 'Сора', 'Аой'],
    'Корея': ['Минджун', 'Джихун', 'Сынхо', 'Донхён', 'Соён', 'Тэмин'],
    'США': ['Эндрю', 'Кевин', 'Дэниел', 'Райан', 'Эмили', 'Брайан'],
    'Польша': ['Якуб', 'Михал', 'Томаш', 'Адам', 'Зофия', 'Матеуш'],
    'Канада': ['Лиам', 'Итан', 'Ной', 'Оуэн', 'Хлоя', 'Лукас'],
    'Индия': ['Арьян', 'Рохан', 'Адитья', 'Вивек', 'Ананья', 'Ишаан'],
    'Бразилия': ['Педро', 'Лукас', 'Матеус', 'Тьяго', 'Жулия', 'Рафаэл'],
    'Вьетнам': ['Минь', 'Дык', 'Хоанг', 'Куанг', 'Линь', 'Нам'],
    'Иран': ['Али', 'Реза', 'Амир', 'Парса', 'Сара', 'Арьян'],
    'Турция': ['Эмре', 'Мерт', 'Керем', 'Арда', 'Элиф', 'Бурак'],
    'Германия': ['Феликс', 'Йонас', 'Пауль', 'Макс', 'Лена', 'Лукас'],
    'Италия': ['Маттео', 'Лоренцо', 'Марко', 'Лука', 'Джулия', 'Алессандро'],
    'Сингапур': ['Райан', 'Цзе', 'Эйдан', 'Маркус', 'Рэйчел', 'Вэй'],
  },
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
   late {min,tier,progress}           — бонус, если на задаче уже min AC
   debug, shield, noBugs, lose, nextFocus
   push (бонус к шансу следующего пропихивания), pushSafe, pushFree: N, excludeFake: N
   heal, healPerHand, draw, focus, tourTier, permTier, revealTour,
   mental (потеря), addCurse, discardOne
   exhaust — раз за тур, once — раз за забег, global — не требует задачи   */
const CARDS = {
  /* --- IDEA: разведка --- */
  analyze:   { name: 'Анализ ограничений', type: 'IDEA', rar: 'c', cost: 1, tier: 2, progress: 8, reveal: 1, desc: 'Раскрывает 1 тег задачи.' },
  samples:   { name: 'Разбор примеров вручную', type: 'IDEA', rar: 'c', cost: 1, tier: 1, progress: 6, reveal: 1, draw: 1, desc: 'Раскрывает 1 тег и добирает карту.' },
  reduce:    { name: 'Сведение к известной задаче', type: 'IDEA', rar: 'u', cost: 2, tier: 4, progress: 20, reveal: 'all', desc: 'Раскрывает все теги задачи.' },
  counter:   { name: 'Контрпример', type: 'IDEA', rar: 'u', cost: 1, tier: 3, progress: 10, excludeFake: 2, desc: 'Исключает 2 ложных тега.' },
  clar:      { name: 'Вопрос жюри', type: 'IDEA', rar: 'c', cost: 0, tier: 1, progress: 4, excludeFake: 1, exhaust: true, desc: 'Исключает 1 ложный тег. Ответ жюри: «Без комментариев».' },
  jurytests: { name: 'Угадать тесты жюри', type: 'IDEA', rar: 'u', cost: 1, tier: 2, progress: 10, reveal: 1, push: 0.15, desc: 'Раскрывает 1 тег.' },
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
  brainstorm:{ name: 'Мозговой штурм', type: 'IDEA', rar: 'u', cost: 1, tier: 3, progress: 10, perHand: { type: 'CODE', progress: 8 }, desc: '+8 прогресса за каждую карту CODE в руке.' },
  hunch:     { name: 'Решение на глаз', type: 'IDEA', rar: 'c', cost: 0, tier: 3, progress: 8, bugs: 1, desc: 'Бесплатно, но с багом.' },
  similar:   { name: 'Вспомнить похожую', type: 'IDEA', rar: 'u', cost: 1, tier: 3, progress: 12, perSolved: { progress: 5, max: 35 }, desc: '+5 прогресса за каждый AC этого тура (до +35).' },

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
  finisher:  { name: 'Дожать до сотки', type: 'CODE', rar: 'u', cost: 1, tier: 3, progress: 20, late: { min: 3, tier: 2, progress: 36 }, desc: 'Если на задаче уже 3+ AC: ещё +2 Tier и +36 прогресса.' },
  anneal:    { name: 'Имитация отжига', type: 'CODE', rar: 'r', cost: 2, tier: 3, progress: 70, bugs: 1, gamble: 8, desc: 'Ещё от 0 до 8 Tier — как остынет.' },
  bitset:    { name: 'Битсет', type: 'CODE', rar: 'u', cost: 2, tier: 4, progress: 72, exhaust: true, desc: 'Без багов.' },
  hashing:   { name: 'Полиномиальный хеш', type: 'CODE', rar: 'u', cost: 1, tier: 4, progress: 36, bugs: 1, desc: 'Вероятность коллизии мала. Наверное.' },
  /* --- CODE: пропихивание --- */
  cutoffs:   { name: 'Отсечения в переборе', type: 'CODE', rar: 'c', cost: 1, tier: 2, progress: 20, push: 0.10 },
  pragmas:   { name: 'Прагмы на удачу', type: 'CODE', rar: 'c', cost: 0, tier: 1, progress: 4, push: 0.20, exhaust: true },
  constopt:  { name: 'Оптимизация константы', type: 'CODE', rar: 'u', cost: 1, tier: 2, progress: 26, push: 0.25 },
  simd:      { name: 'Ручной SIMD', type: 'CODE', rar: 'r', cost: 2, tier: 4, progress: 66, bugs: 1, push: 0.40 },
  sqrtdec:   { name: 'Корневая декомпозиция', type: 'CODE', rar: 'u', cost: 2, tier: 4, progress: 50, push: 0.20, tag: 'ds', tagBonus: { tier: 2, progress: 28 } },
  /* --- CODE: алгоритмы --- */
  digitdp: { name: 'ДП по цифрам', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'dp', tagBonus: { tier: 2, progress: 34 } },
  euler: { name: 'Эйлеров обход', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'trees', tagBonus: { tier: 2, progress: 34 } },
  modinv: { name: 'Обратные по модулю', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'math', tagBonus: { tier: 2, progress: 34 } },
  exchange: { name: 'Перестановочный аргумент', type: 'CODE', rar: 'u', cost: 2, tier: 5, progress: 54, bugs: 1, tag: 'greedy', tagBonus: { tier: 2, progress: 34 } },
  slope: { name: 'Slope trick', type: 'CODE', rar: 'r', cost: 2, tier: 6, progress: 58, bugs: 1, tag: 'greedy', tagBonus: { tier: 2, progress: 40 } },
  cascade: { name: 'Дробный каскад', type: 'CODE', rar: 'r', cost: 2, tier: 6, progress: 58, bugs: 1, tag: 'binsearch', tagBonus: { tier: 2, progress: 40 } },
  induction: { name: 'Построение по индукции', type: 'CODE', rar: 'r', cost: 2, tier: 6, progress: 58, bugs: 1, tag: 'constructive', tagBonus: { tier: 2, progress: 40 } },
  dinic:     { name: 'Алгоритм Диница', type: 'CODE', rar: 'r', cost: 3, tier: 8, progress: 92, bugs: 2, tag: 'graphs', tagBonus: { tier: 2, progress: 50 } },
  bfs:       { name: 'BFS по клеткам', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'graphs', tagBonus: { tier: 2, progress: 16 } },
  dfs:       { name: 'Обход дерева', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'trees', tagBonus: { tier: 2, progress: 16 } },
  lowerbound:{ name: 'lower_bound', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'binsearch', tagBonus: { tier: 2, progress: 16 } },
  pattern:   { name: 'Узор по чётности', type: 'CODE', rar: 'c', cost: 1, tier: 3, progress: 24, tag: 'constructive', tagBonus: { tier: 2, progress: 16 } },
  dsu:       { name: 'СНМ с откатами', type: 'CODE', rar: 'r', cost: 2, tier: 6, progress: 58, bugs: 1, tag: 'graphs', tagBonus: { tier: 2, progress: 40 } },
  persistent:{ name: 'Персистентное ДО', type: 'CODE', rar: 'r', cost: 3, tier: 8, progress: 92, bugs: 2, tag: 'ds', tagBonus: { tier: 2, progress: 50 } },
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
  bisect:    { name: 'git bisect', type: 'DEBUG', rar: 'c', cost: 1, debug: 2, progress: 8, desc: 'Снимает 2 бага.' },
  explain:   { name: 'Объяснить соседу', type: 'DEBUG', rar: 'u', cost: 0, debug: 1, heal: 3, exhaust: true, desc: 'Снимает 1 баг. +3 Менталки.' },
  maxtest:   { name: 'Замер на макстесте', type: 'DEBUG', rar: 'u', cost: 1, debug: 1, progress: 6, push: 0.15, pushSafe: true, desc: 'Снимает 1 баг. Следующее неудачное пропихивание не ранит.' },

  /* --- STATE --- */
  breath:    { name: 'Глубокий вдох', type: 'STATE', rar: 'c', cost: 1, global: true, heal: 7, exhaust: true, desc: '+7 Менталки.' },
  meditate:  { name: 'Медитация над условием', type: 'STATE', rar: 'u', cost: 1, global: true, healPerHand: 2, exhaust: true, desc: '+2 Менталки за каждую карту в руке.' },
  context:   { name: 'Переключение контекста', type: 'STATE', rar: 'c', cost: 0, global: true, discardOne: true, draw: 2, exhaust: true, desc: 'Сбросить проклятие или карту на выбор и добрать 2.' },
  energy:    { name: 'Банка энергетика', type: 'STATE', rar: 'c', cost: 0, global: true, focus: 2, addCurse: 'absent', exhaust: true, desc: '+2 Фокуса. В сброс уходит проклятие «Рассеянность».' },
  checklist: { name: 'Чек-лист тайм-менеджмента', type: 'STATE', rar: 'u', cost: 1, global: true, draw: 3, desc: 'Добрать 3 карты.' },
  secondwind:{ name: 'Второе дыхание', type: 'STATE', rar: 'u', cost: 0, global: true, heal: 4, focus: 1, lowMental: { below: 50, focus: 1, heal: 6 }, exhaust: true, desc: '+1 Фокус и +4 Менталки. Если Менталка ниже 50: ещё +1 Фокус и +6.' },
  editorial: { name: 'Разбор эдиториала', type: 'STATE', rar: 'r', cost: 2, global: true, permTier: 1, revealTour: true, once: true, desc: 'Навсегда +1 Базовый Tier. Раскрывает все теги тура. Карта исчезает.' },
  snack:     { name: 'Шоколадка из автомата', type: 'STATE', rar: 'c', cost: 0, global: true, heal: 3, draw: 1, exhaust: true, desc: '+3 Менталки и карта.' },
  nap:       { name: 'Сон на парте', type: 'STATE', rar: 'u', cost: 2, global: true, heal: 14, nextFocus: 1, exhaust: true, desc: '+14 Менталки. +1 Фокус на следующий ход.' },
  stubborn:  { name: 'Упрямство', type: 'STATE', rar: 'u', cost: 1, global: true, pushFree: 3, draw: 1, exhaust: true, desc: 'Следующие 3 пропихивания не стоят Фокуса. Добрать карту.' },
  washup:    { name: 'Выйти умыться', type: 'STATE', rar: 'c', cost: 1, global: true, heal: 5, draw: 1, exhaust: true, desc: '+5 Менталки и карта.' },
  laststand: { name: 'Последний рывок', type: 'STATE', rar: 'r', cost: 0, global: true, focus: 3, mental: 8, exhaust: true, desc: '+3 Фокуса ценой 8 Менталки.' },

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
  o3:       { name: '#pragma GCC optimize("O3")', icon: '⚡', desc: '45% шанс превратить TLE в AC при Submit. +10% к шансу пропихнуть.', mods: { tleSave: 0.45, push: 0.10 } },
  fastio:   { name: 'Шаблон Fast I/O', icon: '⏩', desc: 'Первая карта каждого тура дешевле на 1.', mods: { firstDiscount: 1 } },
  duck:     { name: 'Резиновая уточка', icon: '🦆', desc: 'Раз за тур блокирует урон от проваленного Submit.', mods: { blockFail: 1 } },
  chat:     { name: 'Чат олимпиадников', icon: '💬', desc: 'Показывает скрытые пороги с точностью ±20. Менталка после каждого этапа +3.', mods: { thrRange: 1, stageHeal: 3 } },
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
  cactus:   { name: 'Кактус у монитора', icon: '🌵', desc: 'Первый AC на задаче лечит ещё 3 Менталки.', mods: { acHeal: 3 } },
  marker:   { name: 'Чёрный маркер', icon: '🖊️', desc: 'На задачах с пассивкой босса на 20% больше прогресса.', mods: { bossProgress: 0.2 } },
  watch:    { name: 'Спортивные часы', icon: '⌚', desc: 'Усталость каждого хода меньше на 1.', mods: { fatigue: -1 } },
  badge:    { name: 'Бейдж участника', icon: '🪪', desc: '+2 Фокуса на первом ходу каждого дня официальной олимпиады.', mods: { officialFocus: 2 } },
  hypnotes: { name: 'Блокнот гипотез', icon: '🔎', desc: 'У новых задач на 1 подозреваемый тег меньше.', mods: { suspects: -1 } },
  server:   { name: 'Быстрый сервер жюри', icon: '🚀', desc: '+15% к шансу пропихнуть.', mods: { push: 0.15 } },
  backpack: { name: 'Большой рюкзак', icon: '🎒', desc: 'Лимит руки +1. Первый сброс карты за ход добирает новую.', mods: { handLimit: 1, discardDraw: 1 } },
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
  { name: 'Дежурство по классу', tags: ['greedy', 'ds'], band: [0, 2], text: 'Распределить тряпки так, чтобы доска была чистой к каждому уроку.' },
  { name: 'Очередь в гардероб', tags: ['ds', 'binsearch'], band: [0, 2], text: 'Сколько человек пролезет без очереди за K минут?' },
  { name: 'Ёлка в актовом зале', tags: ['trees', 'greedy'], band: [0, 3], text: 'Развесить гирлянды, чтобы ветки не перевесили.' },
  { name: 'Сборы в горах', tags: ['graphs', 'dp'], band: [1, 4], text: 'Подняться к лагерю, теряя не больше одного участника за перевал.' },
  { name: 'Код от домофона', tags: ['constructive', 'binsearch'], band: [1, 4], text: 'Подобрать код, пока не вышла бабушка со второго этажа.' },
  { name: 'Ханский шатёр', tags: ['math', 'constructive'], band: [2, 5], text: 'Поставить опоры так, чтобы центр масс не сбежал.' },
  { name: 'Сломанный эскалатор', tags: ['dp', 'binsearch'], band: [2, 5], text: 'Подняться, если каждая третья ступень едет вниз.' },
  { name: 'Спутниковая связь', tags: ['graphs', 'math'], band: [3, 6], text: 'Соединить станции, пока спутник над горизонтом.' },
  { name: 'Рынок криптовалют', tags: ['greedy', 'dp'], band: [3, 6], text: 'Максимальная прибыль, если цены известны заранее. Увы, только в задаче.' },
  { name: 'Реставрация мозаики', tags: ['constructive', 'trees'], band: [4, 6], text: 'Собрать мозаику по описанию человека, который её не видел.' },
  /* «Гробы»: 3 тега, всегда с пассивкой босса */
  { name: 'Проклятие председателя жюри', tags: ['dp', 'ds', 'math'], band: [0, 6], coffin: true, text: 'Условие на три страницы, последняя утеряна.' },
  { name: 'Задача, которую никто не сдал', tags: ['trees', 'ds', 'constructive'], band: [1, 6], coffin: true, text: 'В прошлом году максимум по ней был 11 баллов.' },
  { name: 'Лабиринт чекера', tags: ['graphs', 'binsearch', 'constructive'], band: [1, 6], coffin: true, text: 'Чекер отвечает правду, но не всю.' },
  { name: 'Бесконечный турнир', tags: ['greedy', 'math', 'dp'], band: [2, 6], coffin: true, text: 'Посчитать исходы турнира, который ещё не закончился.' },
  { name: 'Дерево на дереве', tags: ['trees', 'dp', 'graphs'], band: [3, 6], coffin: true, text: 'Каждая вершина — тоже дерево. Да, рекурсивно.' },
  { name: 'Последний сабтаск', tags: ['binsearch', 'ds', 'greedy'], band: [2, 6], coffin: true, text: 'Все остальные сабтаски — просто чтобы вы не расстраивались.' },
  { name: 'Тишина в зале', tags: ['math', 'graphs', 'constructive'], band: [3, 6], coffin: true, text: 'Слышно только, как кто-то закрывает эту вкладку.' },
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
  { name: 'Интернет в поезде', text: 'Связь есть на станциях. Контест — между станциями.', options: [
    { label: 'Писать офлайн', hint: '−7 Менталки, улучшить случайную карту', effects: { heal: -7, upgrade: 1 } },
    { label: 'Смотреть в окно', hint: '+7 Менталки', effects: { heal: 7 } } ] },
  { name: 'Сломалась клавиша', text: 'Залипает точка с запятой. Именно она.', options: [
    { label: 'Терпеть', hint: 'Необычная карта и «Баг с индексацией»', effects: { card: 'u', curse: 'offbyone' } },
    { label: 'Чинить весь вечер', hint: '−5 Менталки', effects: { heal: -5 } } ] },
  { name: 'Вопрос младшекласснику', text: 'Пятиклассник просит объяснить рекурсию. Чтобы её объяснить, нужно объяснить рекурсию.', options: [
    { label: 'Объяснить', hint: '60%: +1 Базовый Tier, иначе −10 Менталки', effects: { chance: 0.6, win: { base: 1 }, lose: { heal: -10 } } },
    { label: 'Дать ссылку', hint: 'Обычная карта', effects: { card: 'c' } } ] },
  { name: 'Спор о стиле кода', text: 'Скобка на той же строке или на новой? Чат горит третий час.', options: [
    { label: 'Доказать свою правоту', hint: '50%: редкая карта, иначе −12 Менталки', effects: { chance: 0.5, win: { card: 'r' }, lose: { heal: -12 } } },
    { label: 'Удалить чат и старый код', hint: 'Убрать карту из колоды', effects: { removeCard: 1 } } ] },
  { name: 'Лагерь на Иссык-Куле', text: 'Программа: утром контест, днём озеро. Или наоборот.', options: [
    { label: 'Озеро', hint: '+15 Менталки', effects: { heal: 15 } },
    { label: 'Контест', hint: '−10 Менталки, необычная карта и улучшение', effects: { heal: -10, card: 'u', upgrade: 1 } } ] },
  { name: 'Старый ноутбук', text: 'Брат отдаёт ноутбук. Он греется, шумит и помнит Pascal.', options: [
    { label: 'Забрать', hint: 'Случайный артефакт и две «Рассеянности»', effects: { artifact: 1, curse: 'absent', curse2: 'absent' } },
    { label: 'Отказаться', hint: '+4 Менталки', effects: { heal: 4 } } ] },
];

/* ---------- ДОСТИЖЕНИЯ ----------
   Условия проверяет engine.js. total + n — накопительные за все забеги.
   Классы, которые открывает достижение, указаны в STYLES (поле unlock). */
const ACHIEVEMENT_GROUPS = { path: 'Путь', skill: 'Мастерство', risk: 'Гипотезы и риск', deck: 'Колода и реликвии', total: 'За всё время' };
const ACHIEVEMENTS = {
  rayon:     { group: 'path', name: 'Первый диплом', desc: 'Пройти Районную олимпиаду.' },
  oblast:    { group: 'path', name: 'Гордость области', desc: 'Пройти Областную олимпиаду.' },
  respa:     { group: 'path', name: 'Призёр Респы', desc: 'Получить серебро или золото на Респе.' },
  izho:      { group: 'path', name: 'Международный уровень', desc: 'Пройти Жаутыковскую олимпиаду.' },
  ioi:       { group: 'path', name: 'Медалист IOI', desc: 'Пройти финал IOI.' },
  realism:   { group: 'path', name: 'Настоящий реалист', desc: 'Победить в режиме «Реализм IOI».' },
  allmods:   { group: 'path', name: 'Мазохист', desc: 'Победить с тремя модификаторами сразу.' },
  comeback:  { group: 'path', name: 'Король камбэков', desc: 'Пройти олимпиаду после проваленного первого дня.' },
  edge:      { group: 'path', name: 'На морально-волевых', desc: 'Пройти олимпиаду с Менталкой не выше 15.' },
  lastturn:  { group: 'path', name: 'На последней минуте', desc: 'Набрать проходной на последнем ходу последнего дня.' },
  first:     { group: 'path', name: 'Первая строчка', desc: 'Занять 1-е место в таблице официальной олимпиады.' },
  gold3:     { group: 'path', name: 'Золотая серия', desc: 'Три золота за один забег.' },

  hundred:   { group: 'skill', name: 'Сотка в зачёт!', desc: 'Набрать 100 баллов за одну задачу.' },
  double:    { group: 'skill', name: 'Две сотки', desc: 'Решить на 100 две задачи за тур.' },
  perfect:   { group: 'skill', name: 'Абсолют', desc: '300 из 300 за один тур.' },
  clean:     { group: 'skill', name: 'Чистая работа', desc: '200+ баллов за тур без единого провала Submit.' },
  five:      { group: 'skill', name: 'Пакетная сдача', desc: 'Сдать 5 сабтасков одной посылкой.' },
  oneshot:   { group: 'skill', name: 'С первой посылки', desc: 'Получить все 100 баллов за задачу одной посылкой.' },
  coffin:    { group: 'skill', name: 'Гробокопатель', desc: 'Набрать 100 баллов за «гроб».' },
  tier15:    { group: 'skill', name: 'Мастер алгоритмов', desc: 'Открыть на задаче Tier 15 или выше.' },
  tier20:    { group: 'skill', name: 'Гроссмейстер Tier 20', desc: 'Открыть на задаче Tier 20.' },

  sherlock:  { group: 'risk', name: 'Шерлок', desc: 'Вычислить тег методом исключения.' },
  trio:      { group: 'risk', name: 'Ясновидящий', desc: 'Три верные гипотезы за один тур.' },
  gamble:    { group: 'risk', name: 'Пан или пропал', desc: 'Получить AC при шансе провала 60% и выше.' },
  shield:    { group: 'risk', name: 'Стресс не прошёл зря', desc: 'Стресс-тест спас посылку от WA.' },
  push1:     { group: 'risk', name: 'Запихал!', desc: 'Пропихнуть сабтаск, на который не хватало Tier.' },
  pushgap:   { group: 'risk', name: 'Законы асимптотики не писаны', desc: 'Пропихнуть сабтаск, до которого не хватало 3 Tier и больше.' },
  burnout:   { group: 'risk', name: 'Выгорание', desc: 'Закончить забег с нулевой Менталкой.' },
  zero:      { group: 'risk', name: 'Бывает', desc: 'Закончить тур с нулём баллов.' },

  relics:    { group: 'deck', name: 'Охотник за реликвиями', desc: 'Собрать 5 артефактов за забег.' },
  relics10:  { group: 'deck', name: 'Музей олимпиадника', desc: 'Собрать 10 артефактов за забег.' },
  minimal:   { group: 'deck', name: 'Ничего лишнего', desc: 'Пройти олимпиаду с колодой не больше 12 карт.' },
  bigdeck:   { group: 'deck', name: 'Библиотека алгоритмов', desc: 'Собрать колоду из 25 карт.' },
  polished:  { group: 'deck', name: 'До блеска', desc: 'Улучшить одну карту дважды.' },
  patience:  { group: 'deck', name: 'Терпение', desc: 'Сыграть карту, пролежавшую в руке 6 ходов.' },
  curses:    { group: 'deck', name: 'Экзорцист', desc: 'Снять 3 проклятия за забег.' },
  cleanup:   { group: 'deck', name: 'Генеральная уборка', desc: 'Сбросить 15 карт за забег.' },

  runs10:    { group: 'total', name: 'Ещё один забег', desc: 'Начать 10 забегов.', total: 'runs', n: 10 },
  ac100:     { group: 'total', name: 'Сотня зелёных', desc: 'Сдать 100 сабтасков.', total: 'ac', n: 100 },
  ac1000:    { group: 'total', name: 'Тысяча зелёных', desc: 'Сдать 1000 сабтасков.', total: 'ac', n: 1000 },
  push10:    { group: 'total', name: 'Мастер пропихивания', desc: 'Пропихнуть 10 сабтасков.', total: 'pushes', n: 10 },
  hits50:    { group: 'total', name: 'Нюх на теги', desc: 'Угадать 50 гипотез.', total: 'hits', n: 50 },
  styles3:   { group: 'total', name: 'Универсал', desc: 'Пройти Районку тремя разными классами.', total: 'styles', n: 3 },
  styles8:   { group: 'total', name: 'Человек-команда', desc: 'Пройти Районку восемью разными классами.', total: 'styles', n: 8 },
};
