const crypto = require('node:crypto');

// Кодує рядок або буфер у формат base64url (без +, / та =) для заголовка і payload JWT
function base64urlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

// Декодує рядок base64url назад у звичайний UTF-8 текст
function base64urlDecode(str) {
  return Buffer.from(String(str), 'base64url').toString('utf8');
}

// Генерує випадкову 16-байтну сіль та рахує хеш пароля через scrypt (пароль у БД не зберігається)
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

// Перевіряє пароль за збереженим "salt:hash" через timingSafeEqual, щоб уникнути timing-атак
function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;

  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;

  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

// Формує стандартний JWT із трьох частин і підписує HMAC-SHA256 (HS256) переданим секретом
function signJwt(payload, secret) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64urlEncode(JSON.stringify(header));
  const encodedPayload = base64urlEncode(JSON.stringify(payload));
  const data = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

// Перевіряє структуру JWT, підпис HS256, наявність обов'язкових полів і термін дії (exp)
function verifyJwt(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedPayload, signature] = parts;
  if (!encodedHeader || !encodedPayload || !signature) return null;

  // Перераховуємо очікуваний підпис і порівнюємо у "сталому часі"
  const data = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  // Розбираємо payload із base64url
  let payload;
  try {
    payload = JSON.parse(base64urlDecode(encodedPayload));
  } catch {
    return null;
  }

  // Перевіряємо наявність sub та чи не прострочений токен (exp у секундах Unix)
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || payload.sub === undefined || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return null;
  }

  return payload;
}

// Створює хелпери та middleware для роботи з користувачами, токенами й ролями на базі БД SQLite
function createAuthHelpers(db, authConfig) {
  const secret = authConfig.secret;
  // Термін життя токена в секундах (за замовчуванням 3600 с = 1 година)
  const tokenTtl = Number.isFinite(Number(authConfig.tokenTtl)) ? Number(authConfig.tokenTtl) : 3600;
  // Множина email-адрес, які при реєстрації автоматично отримують роль 'admin'
  const adminEmails = new Set(
    (Array.isArray(authConfig.adminEmails) ? authConfig.adminEmails : [])
      .map((e) => String(e).trim().toLowerCase())
      .filter(Boolean)
  );

  // Створюємо таблицю users, якщо вона ще не існує
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'admin'))
    );
  `);

  // Пошук користувача за email (включаючи password_hash для перевірки пароля при логіні)
  function findUserByEmail(email) {
    return db.prepare('SELECT id, email, password_hash, role FROM users WHERE email = ?').get(email);
  }

  // Пошук користувача за id без повернення хешу пароля
  function findUserById(id) {
    return db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(id);
  }

  // Реєструє нового користувача з хешованим паролем і призначає роль ('admin' або 'user')
  function createUser({ email, password }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const role = adminEmails.has(normalizedEmail) ? 'admin' : 'user';
    const passwordHash = hashPassword(password);
    const info = db
      .prepare('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)')
      .run(normalizedEmail, passwordHash, role);
    return {
      id: Number(info.lastInsertRowid),
      email: normalizedEmail,
      role,
    };
  }

  // Генерує підписаний JWT для користувача з полями sub, role, iat та exp
  function issueToken(user) {
    const nowSec = Math.floor(Date.now() / 1000);
    return signJwt(
      {
        sub: user.id,
        role: user.role,
        iat: nowSec,
        exp: nowSec + tokenTtl,
      },
      secret
    );
  }

  // Дістає Bearer-токен із заголовка Authorization, перевіряє його та звіряє користувача в БД
  function authenticateRequest(req) {
    const header = req.headers?.authorization || req.headers?.Authorization;
    if (typeof header !== 'string') return null;

    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;

    const token = match[1].trim();
    const payload = verifyJwt(token, secret);
    if (!payload) return null;

    // Перевіряємо, що користувач усе ще існує в БД і його роль не змінилася відносно токена
    const user = findUserById(payload.sub);
    if (!user || user.role !== payload.role) return null;

    return user;
  }

  // Middleware: вимагає валідний токен; у разі помилки передає 401 у централізований обробник
  function requireAuth(req, res, next) {
    const user = authenticateRequest(req);
    if (!user) {
      const err = new Error('Unauthorized');
      err.status = 401;
      return next(err);
    }
    req.user = user;
    return next();
  }

  // Middleware: перевіряє, чи має автентифікований користувач роль 'admin' (інакше 403)
  function requireAdmin(req, res, next) {
    if (!req.user) {
      const err = new Error('Unauthorized');
      err.status = 401;
      return next(err);
    }
    if (req.user.role !== 'admin') {
      const err = new Error('Forbidden');
      err.status = 403;
      return next(err);
    }
    return next();
  }

  return {
    findUserByEmail,
    findUserById,
    createUser,
    verifyPassword,
    issueToken,
    requireAuth,
    requireAdmin,
  };
}

module.exports = {
  createAuthHelpers,
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
};