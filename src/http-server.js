const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
// Підключаємо логіку фільтрації та статистики з етапу 2
const queryMod = require('./query');

const DEFAULT_DATA = path.join(__dirname, '..', 'data', 'items.json');
const DEFAULT_PUBLIC = path.join(__dirname, '..', 'public');

// Базові MIME-типи для віддачі статичних файлів
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

// Допоміжна функція для JSON-відповідей і CORS-заголовка API
const sendJson = (res, code, data, extraHeaders = {}) => {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
};

// Перевіряємо числові query-параметри (minPrice / maxPrice)
const parseNumParam = (val, name) => {
  if (val === undefined || val === '') return undefined;
  const num = Number(val);
  if (val.trim() === '' || !Number.isFinite(num)) {
    const err = new Error(`Некоректне число у параметрі ${name}`);
    err.statusCode = 400;
    throw err;
  }
  return num;
};

// Перевіряємо, що :id — ціле додатне число
const parsePosId = (raw) => {
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    const err = new Error('ID має бути цілим додатним числом');
    err.statusCode = 400;
    throw err;
  }
  return Number(raw);
};

// Фільтрація через src/query.js (з fallback-логікою про всяк випадок)
const runFilter = (items, opts) =>
  typeof queryMod.filterItems === 'function'
    ? queryMod.filterItems(items, opts)
    : items.filter(
        (x) =>
          (!opts.category || x.category === opts.category) &&
          (opts.minPrice === undefined || Number(x.price) >= opts.minPrice) &&
          (opts.maxPrice === undefined || Number(x.price) <= opts.maxPrice)
      );

// Статистика через src/query.js (з fallback-логікою)
const runStats = (items, category) => {
  if (typeof queryMod.getStats === 'function') return queryMod.getStats(items, category);
  if (typeof queryMod.calcStats === 'function') return queryMod.calcStats(items, category);
  const list = category ? items.filter((x) => x.category === category) : items;
  const prices = list.map((x) => Number(x.price)).filter(Number.isFinite);
  const sum = prices.reduce((a, b) => a + b, 0);
  return {
    count: list.length,
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    avgPrice: prices.length ? Number((sum / prices.length).toFixed(2)) : 0,
  };
};

// Створює сервер без виклику listen() — порт піднімають тести або запуск напряму
function createServer({ dataFile = DEFAULT_DATA, publicDir = DEFAULT_PUBLIC } = {}) {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    // 1. Перевірка стану сервера
    if (pathname === '/health') {
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Method Not Allowed' }, { Allow: 'GET' });
      }
      return sendJson(res, 200, { status: 'ok' });
    }

    // 2. Маршрути API (/api/...)
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      // Preflight-запит CORS
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        return res.end();
      }

      const isKnownRoute =
        pathname === '/api/items' ||
        /^\/api\/items\/[^/]+$/.test(pathname) ||
        pathname === '/api/stats';

      if (!isKnownRoute) {
        return sendJson(res, 404, { error: 'Невідомий маршрут API' });
      }

      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Метод не дозволений' }, { Allow: 'GET, OPTIONS' });
      }

      try {
        const items = JSON.parse(fs.readFileSync(dataFile, 'utf8'));

        if (pathname === '/api/items') {
          const category = url.searchParams.get('category') ?? undefined;
          const minPrice = parseNumParam(url.searchParams.get('minPrice') ?? undefined, 'minPrice');
          const maxPrice = parseNumParam(url.searchParams.get('maxPrice') ?? undefined, 'maxPrice');
          return sendJson(res, 200, runFilter(items, { category, minPrice, maxPrice }));
        }

        const itemMatch = pathname.match(/^\/api\/items\/([^/]+)$/);
        if (itemMatch) {
          const id = parsePosId(decodeURIComponent(itemMatch[1]));
          const item = items.find((x) => Number(x.id) === id);
          if (!item) return sendJson(res, 404, { error: 'Запис не знайдено' });
          return sendJson(res, 200, item);
        }

        const category = url.searchParams.get('category') ?? undefined;
        return sendJson(res, 200, runStats(items, category));
      } catch (err) {
        return sendJson(res, err.statusCode || 500, { error: err.message || 'Помилка сервера' });
      }
    }

    // 3. Віддача статичних файлів із publicDir із захистом від виходу за межі папки
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400);
      return res.end('Bad Request');
    }

    const rel = decoded.replace(/\\/g, '/').replace(/^\/+/, '') || 'index.html';
    const root = path.resolve(publicDir);
    const targetFile = path.resolve(root, rel);

    // Якщо шлях виходить за межі publicDir — блокуємо
    if (targetFile !== root && !targetFile.startsWith(root + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
      res.writeHead(404);
      return res.end('Not Found');
    }

    const ext = path.extname(targetFile).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(targetFile).pipe(res);
  });
}

// Запускається лише при прямому виклику `node src/http-server.js`
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => console.log(`http://localhost:${port}`));
}

module.exports = { createServer };