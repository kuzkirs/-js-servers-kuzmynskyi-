# Інструкція розгортання з нуля

## 1. Вимоги до середовища
* **Git**
* **Node.js

## 2. Клонування репозиторію
```bash
git clone <URL_РЕПОЗИТОРІЮ>
cd <ПАПКА_РЕПОЗИТОРІЮ>
```

## 3. Встановлення залежностей
```bash
npm install
```

## 4. Налаштування змінних середовища
Створіть файл `.env` у корені проєкту на основі `.env.example` і вкажіть значення змінних (особливо `JWT_SECRET`):

```bash
cp .env.example .env
```

У PowerShell:
```powershell
Copy-Item .env.example .env
```

Приклад вмісту `.env`:
```env
PORT=3000
DB_FILE=data/app.db
JWT_SECRET=your-strong-secret-key
```

## 5. Запуск сервера та перевірка
Запустіть REST API:
```bash
npm run api
```

Сервер запуститься на `http://localhost:<PORT>/api` (за замовчуванням `http://localhost:3000/api`), каталог і файл БД створяться автоматично.

Перевірка запитом:
```bash
curl http://localhost:3000/api/categories
```
У відповідь повернеться `[]` (або список категорій), а в консолі сервера з'явиться лог із методом, шляхом, статусом і часом обробки запиту.

Запуск автотестів:
```bash
npm test
```

## 6. Перевірка

Перевірку виконано у чистому клоні репозиторію в каталозі `C:\Temp\sr6-check` на **Node.js v24.22.0** (Windows, PowerShell)[cite: 2, 5].

1. **Клонування та підготовка середовища:**
```powershell
cd C:\Temp
git clone C:\Users\K.Kuzmynskiy\-js-servers-kuzmynskyi- sr6-check
cd sr6-check
npm install
Copy-Item .env.example .env
```
Залежності встановлено (65 пакетів, 0 вразливостей), файл `.env` створено з `.env.example`[cite: 2, 5].

2. **Запуск сервера та перевірка API / логування:**
```powershell
npm run api
curl.exe -i http://localhost:3000/api/categories
```
- Отримано відповідь `HTTP/1.1 200 OK` з тілом `[]`[cite: 5].

![200 OK](image.png)

- У консолі сервера зафіксовано лог запиту (`[2026-12-08T14:17:12.545Z] GET /api/categories -> 200 (1.4 ms)`)[cite: 5], а також логування `404` (`[WARN] ... | status: 404 | reason: Not found`) для неіснуючих шляхів (`/api`, `/favicon.ico`)[cite: 5].

3. **Запуск тестів:**
```powershell
npm test
```
- Усі функціональні перевірки (95 тестів у 19 наборах) відпрацювали успішно[cite: 5]; логування запитів та помилок (`[ERROR]` / `[WARN]` із `status` і `reason`) підтверджено[cite: 5].
- Під час очищення тимчасового каталогу SQLite (`stage5-7Rn2lJ`) у Windows виникла помилка `EPERM: Permission denied` при виклику `rmSync` у `test/stage5.test.js` (типова для Windows блокування файлу БД під час завершення процесу)[cite: 5].

4. **Висновки щодо інструкції:**
Інструкція актуальна й відтворюється; під час першого клонування до коміту `.env.example` файл був відсутній у репозиторії[cite: 3, 4], тож перед перевіркою важливо мати `.env.example` зафіксованим у Git.