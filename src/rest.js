const express = require('express');
const { openDb, DEFAULT_DB_FILE } = require('./db');
const { createAuthHelpers } = require('./auth');

// Допоміжна функція для створення HTTP-помилки зі статусом та масивом details
function createHttpError(statusCode, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
}

// Перевірка :id у маршруті — має бути цілим додатним числом
function parsePositiveId(raw) {
  if (!/^\d+$/.test(String(raw))) {
    throw createHttpError(400, 'Invalid id: must be a positive integer');
  }
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createHttpError(400, 'Invalid id: must be a positive integer');
  }
  return id;
}

// Перевірка дати формату РРРР-ММ-ДД та реальності календарної дати
function isValidDateString(val) {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return false;
  }
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

// Валідація email та пароля для реєстрації (email коректний, пароль >= 8 символів)
function validateRegisterPayload(body) {
  const details = [];
  const data = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const emailRaw = typeof data.email === 'string' ? data.email.trim() : '';
  if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
    details.push({ field: 'email', message: 'valid email is required' });
  }

  if (typeof data.password !== 'string' || data.password.length < 8) {
    details.push({ field: 'password', message: 'password must be at least 8 characters' });
  }

  if (details.length > 0) {
    throw createHttpError(400, 'validation failed', details);
  }

  return {
    email: emailRaw.toLowerCase(),
    password: data.password,
  };
}

// Валідація назви категорії (рядок 1..50 символів)
function validateCategoryName(rawName) {
  if (typeof rawName !== 'string') {
    return {
      valid: false,
      details: [{ field: 'name', message: 'name must be a string' }],
    };
  }
  const trimmed = rawName.trim();
  if (trimmed.length < 1 || trimmed.length > 50) {
    return {
      valid: false,
      details: [{ field: 'name', message: 'name length must be between 1 and 50' }],
    };
  }
  return { valid: true, details: [], value: trimmed };
}

// Валідація полів товару (для POST/PUT — усі поля, для PATCH — лише передані)
function validateProductPayload(body, db, { partial = false } = {}) {
  const details = [];
  const data = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const has = (key) => Object.prototype.hasOwnProperty.call(data, key);

  // title: рядок 1-100 символів
  if (!partial || has('title')) {
    if (
      typeof data.title !== 'string' ||
      data.title.trim().length < 1 ||
      data.title.trim().length > 100
    ) {
      details.push({
        field: 'title',
        message: 'title must be a string of 1..100 characters',
      });
    }
  }

  // categoryId: ціле > 0 та існує в таблиці categories
  if (!partial || has('categoryId')) {
    const cid = data.categoryId;
    if (typeof cid !== 'number' || !Number.isInteger(cid) || cid <= 0) {
      details.push({
        field: 'categoryId',
        message: 'categoryId must be a positive integer',
      });
    } else {
      const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(cid);
      if (!cat) {
        details.push({
          field: 'categoryId',
          message: 'category does not exist',
        });
      }
    }
  }

  // price: число >= 0
  if (!partial || has('price')) {
    if (
      typeof data.price !== 'number' ||
      !Number.isFinite(data.price) ||
      data.price < 0
    ) {
      details.push({ field: 'price', message: 'number >= 0' });
    }
  }

  // quantity: ціле >= 0
  if (!partial || has('quantity')) {
    if (
      typeof data.quantity !== 'number' ||
      !Number.isInteger(data.quantity) ||
      data.quantity < 0
    ) {
      details.push({ field: 'quantity', message: 'integer >= 0' });
    }
  }

  // date: РРРР-ММ-ДД
  if (!partial || has('date')) {
    if (!isValidDateString(data.date)) {
      details.push({
        field: 'date',
        message: 'date must be valid YYYY-MM-DD',
      });
    }
  }

  if (details.length > 0) {
    throw createHttpError(400, 'validation failed', details);
  }

  const normalized = {};
  if (has('title')) normalized.title = data.title.trim();
  if (has('categoryId')) normalized.categoryId = data.categoryId;
  if (has('price')) normalized.price = data.price;
  if (has('quantity')) normalized.quantity = data.quantity;
  if (has('date')) normalized.date = data.date;
  return normalized;
}

function createRestApp({ dbFile = DEFAULT_DB_FILE, auth } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Логування кожного запиту: метод, шлях, код стану та час обробки
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = (Number(process.hrtime.bigint() - start) / 1e6).toFixed(1);
      console.log(
        `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs} ms)`
      );
    });
    next();
  });

  const db = openDb(dbFile);

  // Якщо передано конфігурацію auth — активуємо маршрути автентифікації та захист змін
  const authEnabled = Boolean(auth && auth.secret);
  const authHelpers = authEnabled ? createAuthHelpers(db, auth) : null;
  const guardAuth = authEnabled ? authHelpers.requireAuth : (_req, _res, next) => next();
  const guardAdmin = authEnabled
    ? [authHelpers.requireAuth, authHelpers.requireAdmin]
    : [(_req, _res, next) => next()];

  // ================= АВТЕНТИФІКАЦІЯ =================

  if (authEnabled) {
    // POST /api/auth/register — реєстрація користувача (201 без пароля, 400 валідація, 409 дублікат)
    app.post('/api/auth/register', (req, res, next) => {
      try {
        const { email, password } = validateRegisterPayload(req.body);
        const existing = authHelpers.findUserByEmail(email);
        if (existing) {
          throw createHttpError(409, 'Email already registered');
        }

        const created = authHelpers.createUser({ email, password });
        res.status(201).json(created);
      } catch (err) {
        if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          return next(createHttpError(409, 'Email already registered'));
        }
        next(err);
      }
    });

    // POST /api/auth/login — вхід та видача JWT (200 { token }, 401 при невірних даних)
    app.post('/api/auth/login', (req, res, next) => {
      try {
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';

        if (!email || !password) {
          throw createHttpError(401, 'Invalid email or password');
        }

        const user = authHelpers.findUserByEmail(email);
        if (!user || !authHelpers.verifyPassword(password, user.password_hash)) {
          throw createHttpError(401, 'Invalid email or password');
        }

        const token = authHelpers.issueToken(user);
        res.status(200).json({ token });
      } catch (err) {
        next(err);
      }
    });

    // GET /api/auth/me — інформація про поточного користувача за токеном (200 або 401)
    app.get('/api/auth/me', authHelpers.requireAuth, (req, res, next) => {
      try {
        res.status(200).json(req.user);
      } catch (err) {
        next(err);
      }
    });
  }

  // ================= КАТЕГОРІЇ =================

  // GET /api/categories — масив за зростанням id (доступно без токена)
  app.get('/api/categories', (req, res, next) => {
    try {
      const rows = db.prepare('SELECT id, name FROM categories ORDER BY id ASC').all();
      res.status(200).json(rows);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/categories — створення категорії лише для admin (201 + Location, 400, 401, 403, 409)
  app.post('/api/categories', ...guardAdmin, (req, res, next) => {
    try {
      const check = validateCategoryName(req.body?.name);
      if (!check.valid) {
        throw createHttpError(400, 'validation failed', check.details);
      }

      const existing = db
        .prepare('SELECT id FROM categories WHERE name = ?')
        .get(check.value);
      if (existing) {
        throw createHttpError(409, 'Category with this name already exists');
      }

      const info = db
        .prepare('INSERT INTO categories (name) VALUES (?)')
        .run(check.value);
      const created = db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .get(Number(info.lastInsertRowid));

      res
        .status(201)
        .set('Location', `/api/categories/${created.id}`)
        .json(created);
    } catch (err) {
      if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return next(createHttpError(409, 'Category with this name already exists'));
      }
      next(err);
    }
  });

  // GET /api/categories/:id — 200, 404, 400
  app.get('/api/categories/:id', (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const category = db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .get(id);
      if (!category) {
        throw createHttpError(404, 'Category not found');
      }
      res.status(200).json(category);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/categories/:id/products — товари категорії або 404
  app.get('/api/categories/:id/products', (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const category = db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .get(id);
      if (!category) {
        throw createHttpError(404, 'Category not found');
      }

      const items = db
        .prepare(
          'SELECT id, title, categoryId, price, quantity, date FROM products WHERE categoryId = ? ORDER BY id ASC'
        )
        .all(id);
      res.status(200).json(items);
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/categories/:id — перейменування лише для admin (200, 400, 401, 403, 404, 409)
  app.patch('/api/categories/:id', ...guardAdmin, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const current = db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .get(id);
      if (!current) {
        throw createHttpError(404, 'Category not found');
      }

      const check = validateCategoryName(req.body?.name);
      if (!check.valid) {
        throw createHttpError(400, 'validation failed', check.details);
      }

      const conflict = db
        .prepare('SELECT id FROM categories WHERE name = ? AND id != ?')
        .get(check.value, id);
      if (conflict) {
        throw createHttpError(409, 'Category with this name already exists');
      }

      db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(check.value, id);
      const updated = db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .get(id);
      res.status(200).json(updated);
    } catch (err) {
      if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return next(createHttpError(409, 'Category with this name already exists'));
      }
      next(err);
    }
  });

  // DELETE /api/categories/:id — видалення лише для admin (204, 401, 403, 404, 409)
  app.delete('/api/categories/:id', ...guardAdmin, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const current = db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .get(id);
      if (!current) {
        throw createHttpError(404, 'Category not found');
      }

      const linked = db
        .prepare('SELECT COUNT(*) AS cnt FROM products WHERE categoryId = ?')
        .get(id);
      if (linked && linked.cnt > 0) {
        throw createHttpError(409, 'Cannot delete category with existing products');
      }

      db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // ================= ТОВАРИ =================

  // GET /api/products — фільтри, сортування, пагінація + X-Total-Count (доступно без токена)
  app.get('/api/products', (req, res, next) => {
    try {
      const { categoryId, minPrice, maxPrice, sort, limit, offset } = req.query;

      const whereClauses = [];
      const params = [];

      if (categoryId !== undefined) {
        if (!/^\d+$/.test(String(categoryId)) || Number(categoryId) <= 0) {
          throw createHttpError(400, 'Invalid categoryId parameter');
        }
        whereClauses.push('categoryId = ?');
        params.push(Number(categoryId));
      }

      if (minPrice !== undefined) {
        if (
          String(minPrice).trim() === '' ||
          !Number.isFinite(Number(minPrice)) ||
          Number(minPrice) < 0
        ) {
          throw createHttpError(400, 'Invalid minPrice parameter');
        }
        whereClauses.push('price >= ?');
        params.push(Number(minPrice));
      }

      if (maxPrice !== undefined) {
        if (
          String(maxPrice).trim() === '' ||
          !Number.isFinite(Number(maxPrice)) ||
          Number(maxPrice) < 0
        ) {
          throw createHttpError(400, 'Invalid maxPrice parameter');
        }
        whereClauses.push('price <= ?');
        params.push(Number(maxPrice));
      }

      // Білий список сортувань (за однакових значень — за id)
      const sortMap = {
        id: 'id ASC',
        price: 'price ASC, id ASC',
        '-price': 'price DESC, id ASC',
        title: 'title ASC, id ASC',
        '-title': 'title DESC, id ASC',
      };
      const sortKey = sort === undefined ? 'id' : String(sort);
      const orderBy = sortMap[sortKey];
      if (!orderBy) {
        throw createHttpError(400, 'Invalid sort parameter');
      }

      let parsedLimit = 50;
      if (limit !== undefined) {
        if (!/^\d+$/.test(String(limit))) {
          throw createHttpError(400, 'Invalid limit parameter');
        }
        parsedLimit = Number(limit);
        if (parsedLimit < 1 || parsedLimit > 100) {
          throw createHttpError(400, 'limit must be between 1 and 100');
        }
      }

      let parsedOffset = 0;
      if (offset !== undefined) {
        if (!/^\d+$/.test(String(offset))) {
          throw createHttpError(400, 'Invalid offset parameter');
        }
        parsedOffset = Number(offset);
        if (parsedOffset < 0) {
          throw createHttpError(400, 'offset must be >= 0');
        }
      }

      const whereSql = whereClauses.length
        ? `WHERE ${whereClauses.join(' AND ')}`
        : '';

      const totalRow = db
        .prepare(`SELECT COUNT(*) AS total FROM products ${whereSql}`)
        .get(...params);
      const totalCount = totalRow ? Number(totalRow.total) : 0;

      const rows = db
        .prepare(
          `SELECT id, title, categoryId, price, quantity, date FROM products ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
        )
        .all(...params, parsedLimit, parsedOffset);

      res.set('X-Total-Count', String(totalCount)).status(200).json(rows);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/products — створення товару автентифікованим користувачем (201 + Location, 400, 401)
  app.post('/api/products', guardAuth, (req, res, next) => {
    try {
      const normalized = validateProductPayload(req.body, db, { partial: false });

      const info = db
        .prepare(
          'INSERT INTO products (title, categoryId, price, quantity, date) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          normalized.title,
          normalized.categoryId,
          normalized.price,
          normalized.quantity,
          normalized.date
        );

      const created = db
        .prepare(
          'SELECT id, title, categoryId, price, quantity, date FROM products WHERE id = ?'
        )
        .get(Number(info.lastInsertRowid));

      res
        .status(201)
        .set('Location', `/api/products/${created.id}`)
        .json(created);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/products/:id — 200, 404, 400
  app.get('/api/products/:id', (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const product = db
        .prepare(
          'SELECT id, title, categoryId, price, quantity, date FROM products WHERE id = ?'
        )
        .get(id);
      if (!product) {
        throw createHttpError(404, 'Product not found');
      }
      res.status(200).json(product);
    } catch (err) {
      next(err);
    }
  });

  // PUT /api/products/:id — повна заміна товару автентифікованим користувачем (200, 400, 401, 404)
  app.put('/api/products/:id', guardAuth, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const existing = db
        .prepare('SELECT id FROM products WHERE id = ?')
        .get(id);
      if (!existing) {
        throw createHttpError(404, 'Product not found');
      }

      const normalized = validateProductPayload(req.body, db, { partial: false });

      db.prepare(
        'UPDATE products SET title = ?, categoryId = ?, price = ?, quantity = ?, date = ? WHERE id = ?'
      ).run(
        normalized.title,
        normalized.categoryId,
        normalized.price,
        normalized.quantity,
        normalized.date,
        id
      );

      const updated = db
        .prepare(
          'SELECT id, title, categoryId, price, quantity, date FROM products WHERE id = ?'
        )
        .get(id);
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/products/:id — часткове оновлення товару автентифікованим користувачем (200, 400, 401, 404)
  app.patch('/api/products/:id', guardAuth, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const existing = db
        .prepare(
          'SELECT id, title, categoryId, price, quantity, date FROM products WHERE id = ?'
        )
        .get(id);
      if (!existing) {
        throw createHttpError(404, 'Product not found');
      }

      const patch = validateProductPayload(req.body, db, { partial: true });
      const nextTitle = patch.title !== undefined ? patch.title : existing.title;
      const nextCategoryId =
        patch.categoryId !== undefined ? patch.categoryId : existing.categoryId;
      const nextPrice = patch.price !== undefined ? patch.price : existing.price;
      const nextQuantity =
        patch.quantity !== undefined ? patch.quantity : existing.quantity;
      const nextDate = patch.date !== undefined ? patch.date : existing.date;

      db.prepare(
        'UPDATE products SET title = ?, categoryId = ?, price = ?, quantity = ?, date = ? WHERE id = ?'
      ).run(nextTitle, nextCategoryId, nextPrice, nextQuantity, nextDate, id);

      const updated = db
        .prepare(
          'SELECT id, title, categoryId, price, quantity, date FROM products WHERE id = ?'
        )
        .get(id);
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/products/:id — видалення товару автентифікованим користувачем (204, 401, 404)
  app.delete('/api/products/:id', guardAuth, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
      if (!existing) {
        throw createHttpError(404, 'Product not found');
      }

      db.prepare('DELETE FROM products WHERE id = ?').run(id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // Невідомий маршрут -> 404 у форматі JSON
  app.use((req, res) => {
    console.warn(
      `[WARN] ${req.method} ${req.originalUrl} | status: 404 | reason: Not found`
    );
    res.status(404).json({ error: 'Not found' });
  });

  // Централізована обробка помилок (включно з некоректним JSON у тілі запиту)
  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      console.error(
        `[ERROR] ${req.method} ${req.originalUrl} | status: 400 | reason: Invalid JSON`
      );
      return res.status(400).json({ error: 'Invalid JSON' });
    }

    const status = err.statusCode || err.status || 500;
    const reason = err.message || 'Unknown error';

    if (status >= 400 && status < 500) {
      console.error(
        `[ERROR] ${req.method} ${req.originalUrl} | status: ${status} | reason: ${reason}`
      );
      const body = { error: reason };
      if (Array.isArray(err.details)) {
        body.details = err.details;
      }
      return res.status(status).json(body);
    }

    console.error(
      `[ERROR] ${req.method} ${req.originalUrl} | status: 500 | reason: ${reason}`,
      err
    );
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

// Запуск сервера з консолі з підхопленням JWT_SECRET, TOKEN_TTL та ADMIN_EMAILS зі змінних оточення
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const dbFile = process.env.DB_FILE || DEFAULT_DB_FILE;
  const authConfig = process.env.JWT_SECRET
    ? {
        secret: process.env.JWT_SECRET,
        tokenTtl: process.env.TOKEN_TTL ? Number(process.env.TOKEN_TTL) : undefined,
        adminEmails: process.env.ADMIN_EMAILS
          ? process.env.ADMIN_EMAILS.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
      }
    : undefined;

  createRestApp({ dbFile, auth: authConfig }).listen(port, () => {
    console.log(`http://localhost:${port}/api`);
  });
}

module.exports = { createRestApp };