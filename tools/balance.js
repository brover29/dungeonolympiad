/* Процент побед бота: по классам в Базовом режиме и по режимам.
   node tools/balance.js [забегов на строку, по умолчанию 60] */
const { simulate, pols, X } = require('./bot.js');
const n = +process.argv[2] || 60;
X.Engine.styleOpen = () => true;   // открыть все классы
const rate = (mode, styles, random) => {
  let w = 0;
  for (let i = 0; i < n; i++) w += simulate(mode, styles[i % styles.length], random, pols[i % 2 ? 'mix' : 'mixdiv']).win;
  return (100 * w / n).toFixed(0).padStart(4) + '%';
};
const start = ['coder', 'theorist', 'tester'];
console.log('Режимы (стартовые классы)');
for (const m of Object.keys(X.DIFFICULTIES)) console.log(rate(m, start), X.DIFFICULTIES[m].name);
console.log(rate('base', start, 1), 'Базовый, случайные ходы');
console.log('Классы в Базовом режиме');
for (const s of Object.keys(X.STYLES)) console.log(rate('base', [s]), X.STYLES[s].name);
