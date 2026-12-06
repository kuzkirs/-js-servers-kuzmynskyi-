// Підключаємо вбудований модуль SQLite з Node.js (потрібна версія 22.13+)
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// Шлях до файлу БД за замовчуванням: зі змінної DB_FILE або data/app.db
const DB_DEFAULT_PATH =
  process.env.DB_FILE || path.join(__dirname, '..', 'data', 'app.db');

// Відкриває (або створює) файл бази даних і створює таблиці, якщо їх ще немає
function openDb(dbFile = DB_DEFAULT_PATH) {
  if (dbFile !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbFile)), { recursive: true });
  }

  const db = new DatabaseSync(dbFile);

  // Вмикаємо контроль зовнішніх ключів (FOREIGN KEY)
  db.exec('PRAGMA foreign_keys = ON;');

  // Таблиця категорій: id генерується автоматично, name унікальна
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
  `);

  // Таблиця товарів: кожен товар належить категорії через categoryId
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      categoryId INTEGER NOT NULL REFERENCES categories(id),
      price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      date TEXT NOT NULL
    );
  `);

  return db;
}

module.exports = { openDb, DEFAULT_DB_FILE: DB_DEFAULT_PATH };