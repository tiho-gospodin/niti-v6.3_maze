// Использование: node tools/bump-version.js 6.1.0
// Меняет номер версии в index.html, sw.js и version.json одним действием.
const fs = require('fs'), path = require('path');
const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('Укажи версию вида 6.1.0'); process.exit(1); }
const root = path.join(__dirname, '..');
const sub = (f, re, to) => { const p = path.join(root, f); const s = fs.readFileSync(p, 'utf8'); if (!re.test(s)) throw new Error('не найдено в ' + f); fs.writeFileSync(p, s.replace(re, to)); };
sub('index.html', /const APP_VERSION = '[\d.]+';/, `const APP_VERSION = '${v}';`);
sub('sw.js', /const CACHE_VERSION = '[\d.]+';/, `const CACHE_VERSION = '${v}';`);
fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ version: v }) + '\n');
console.log('Версия обновлена до ' + v + '. Загрузи на сервер все файлы.');
