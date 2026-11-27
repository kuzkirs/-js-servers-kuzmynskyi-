// Підключаємо Express, вбудовані модулі fs/path та функції з 2-го етапу
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { filterItems, stats } = require('./query');

// Шляхи за замовчуванням: JSON з даними та папка зі статичними файлами
const DEFAULT_DATA = path.join(__dirname, '..', 'data', 'items.json');
const DEFAULT_PUBLIC = path.join(__dirname, '..', 'public');

// Допоміжна функція для створення помилки зі статусом HTTP (наприклад, 400, 404, 405)
function httpErr(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Перевіряємо числові query-параметри (minPrice / maxPrice)
function parsePrice(val, name) {
  if (val === undefined) return undefined;
  if (typeof val !== 'string' || val.trim() === '' || !Number.isFinite(Number(val))) {
    throw httpErr(400, `Некоректне число у ${name}`);
  }
  return Number(val);
}

// Перевіряємо, що :id — ціле додатне число
function parseId(raw) {
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    throw httpErr(400, 'ID має бути цілим додатним числом');
  }
  return Number(raw);
}

// Власна middleware №1: засікає час обробки запиту і додає заголовок X-Response-Time у форматі "12.34ms"
function xResponseTime(req, res, next) {
  const startNs = process.hrtime.bigint();
  const origWriteHead = res.writeHead.bind(res);

  // Перехоплюємо момент перед відправкою заголовків, щоб встигнути записати заголовок у будь-яку відповідь
  res.writeHead = (statusCode, ...args) => {
    if (!res.headersSent) {
      const ms = (Number(process.hrtime.bigint() - startNs) / 1e6).toFixed(2);
      res.setHeader('X-Response-Time', `${ms}ms`);
    }
    return origWriteHead(statusCode, ...args);
  };

  next();
}

// Власна middleware №2: додає CORS-заголовки для маршрутів API та відповідає 204 на preflight OPTIONS
function apiCors(req, res, next) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // Якщо браузер надіслав preflight-запит OPTIONS — завершуємо його одразу зі статусом 204
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
}

// Створює та налаштовує Express-застосунок без виклику .listen()
function createApp({ dataFile = DEFAULT_DATA, publicDir = DEFAULT_PUBLIC } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Підключаємо вимірювання часу відповіді для всіх запитів (і API, і статика, і помилки)
  app.use(xResponseTime);

  // Перевірка стану сервера
  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // Створюємо окремий роутер для всіх ендпоінтів /api/...
  const api = express.Router();
  api.use(apiCors); // Підключаємо нашу CORS middleware тільки на API

  const readItems = () => JSON.parse(fs.readFileSync(dataFile, 'utf8'));

  // GET /api/items (та 405 для інших методів)
  api.all('/items', (req, res, next) => {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, OPTIONS');
      return next(httpErr(405, 'Метод не дозволений'));
    }
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const minPrice = parsePrice(req.query.minPrice, 'minPrice');
      const maxPrice = parsePrice(req.query.maxPrice, 'maxPrice');
      res.status(200).json(filterItems(readItems(), { category, minPrice, maxPrice }));
    } catch (err) {
      next(err); // Передаємо помилку валідації (400) у централізований обробник
    }
  });

  // GET /api/items/:id (200 — знайдено, 404 — немає такого id, 400 — некоректний id)
  api.all('/items/:id', (req, res, next) => {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, OPTIONS');
      return next(httpErr(405, 'Метод не дозволений'));
    }
    try {
      const id = parseId(req.params.id);
      const item = readItems().find((x) => Number(x.id) === id);
      if (!item) return next(httpErr(404, 'Запис не знайдено'));
      res.status(200).json(item);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/stats (з необов'язковим фільтром ?category=...)
  api.all('/stats', (req, res, next) => {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, OPTIONS');
      return next(httpErr(405, 'Метод не дозволений'));
    }
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const items = readItems();
      const subset = category ? filterItems(items, { category }) : items;
      res.status(200).json(stats(subset));
    } catch (err) {
      next(err);
    }
  });

  // Будь-який невідомий маршрут всередині /api/... повертає 404 у JSON
  api.use((req, res, next) => {
    next(httpErr(404, 'Невідомий маршрут API'));
  });

  // Підключаємо API-роутер за префіксом /api
  app.use('/api', api);

  // Додатковий захист від виходу за межі publicDir через закодовані слеші (%2f, %5c)
  app.use((req, res, next) => {
    try {
      const decoded = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = decoded.replace(/\\/g, '/').replace(/^\/+/, '') || 'index.html';
      const root = path.resolve(publicDir);
      const filePath = path.resolve(root, rel);

      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        return res.status(403).type('text/plain').send('Forbidden');
      }
      next();
    } catch {
      res.status(400).type('text/plain').send('Bad Request');
    }
  });

  // Віддача статичних файлів із папки public
  app.use(express.static(publicDir));

  // Якщо статичний файл не знайдено — 404
  app.use((req, res) => {
    res.status(404).type('text/plain').send('Not Found');
  });

  // Централізована обробка помилок (обов'язково 4 параметри: err, req, res, next)
  app.use((err, req, res, next) => {
    const code = err.statusCode || err.status || 500;
    // Для запитів до API завжди повертаємо JSON формату { "error": "..." }
    if (req.originalUrl === '/api' || req.originalUrl?.startsWith('/api/')) {
      return res.status(code).json({ error: err.message || 'Помилка сервера' });
    }
    res.status(code).type('text/plain').send(err.message || 'Error');
  });

  return app;
}

// Запускаємо сервер лише при прямому виклику `node src/app.js` або `npm start`
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`http://localhost:${port}`));
}

module.exports = { createApp };