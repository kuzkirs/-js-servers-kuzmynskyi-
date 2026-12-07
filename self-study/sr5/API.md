# Документація REST API

Базовий URL: `http://localhost:3000`. Формат запитів і відповідей (окрім `204`) — **JSON**.

## Помилки та валідація
* Звичайна помилка: `{"error": "текст"}`
* Помилка валідації (`400`): `{"error": "validation failed", "details": [{"field": "поле", "message": "причина"}]}`
* Загальні помилки: `400` (`Invalid JSON`, `Invalid id: must be a positive integer`), `404` (`Not found`), `500` (`Internal server error`).

---

## Категорії (`/api/categories`)

### `GET /api/categories`
* **Призначення:** Список усіх категорій за зростанням `id`.
* **Параметри:** немає.
* **Відповідь `200`:** `[{"id": 1, "name": "Поезія"}]`

### `POST /api/categories`
* **Призначення:** Створення категорії (повертає заголовок `Location: /api/categories/:id`).
* **Тіло:** `{"name": "string (1..50, унікальна)"}`
* **Запит:** `{"name": "Фантастика"}`
* **Відповідь `201`:** `{"id": 2, "name": "Фантастика"}`
* **Помилки:** `400` (`validation failed`), `409` (`Category with this name already exists`).

### `GET /api/categories/:id`
* **Призначення:** Отримання категорії за `id`.
* **Параметри шляху:** `id` (ціле > 0).
* **Відповідь `200`:** `{"id": 1, "name": "Поезія"}`
* **Помилки:** `400` (некоректний `id`), `404` (`Category not found`).

### `GET /api/categories/:id/products`
* **Призначення:** Товари вказаної категорії за зростанням `id`.
* **Параметри шляху:** `id` (ціле > 0).
* **Відповідь `200`:** `[{"id": 1, "title": "Кобзар", "categoryId": 1, "price": 250, "quantity": 3, "date": "2026-09-01"}]`
* **Помилки:** `400` (некоректний `id`), `404` (`Category not found`).

### `PATCH /api/categories/:id`
* **Призначення:** Перейменування категорії.
* **Параметри шляху:** `id` (ціле > 0). **Тіло:** `{"name": "string (1..50, унікальна)"}`.
* **Запит:** `{"name": "Сучасна поезія"}`
* **Відповідь `200`:** `{"id": 1, "name": "Сучасна поезія"}`
* **Помилки:** `400` (некоректний `id` або `validation failed`), `404` (`Category not found`), `409` (`Category with this name already exists`).

### `DELETE /api/categories/:id`
* **Призначення:** Видалення категорії, якщо в ній немає товарів.
* **Параметри шляху:** `id` (ціле > 0).
* **Відповідь `204`:** порожнє тіло.
* **Помилки:** `400` (некоректний `id`), `404` (`Category not found`), `409` (`Cannot delete category with existing products`).

---

## Товари (`/api/products`)

### `GET /api/products`
* **Призначення:** Список товарів з фільтрами, сортуванням і пагінацією. Повертає заголовок `X-Total-Count` із загальною кількістю до `limit`/`offset`.
* **Query:** `categoryId` (ціле > 0), `minPrice` (число >= 0), `maxPrice` (число >= 0), `sort` (`id` | `price` | `-price` | `title` | `-title`), `limit` (1..100, за замовчуванням 50), `offset` (>= 0, за замовчуванням 0).
* **Запит:** `GET /api/products?categoryId=1&minPrice=100&sort=-price&limit=10&offset=0`
* **Відповідь `200`:** `[{"id": 1, "title": "Кобзар", "categoryId": 1, "price": 250, "quantity": 3, "date": "2026-09-01"}]`
* **Помилки:** `400` (некоректні query-параметри).

### `POST /api/products`
* **Призначення:** Створення товару (повертає заголовок `Location: /api/products/:id`).
* **Тіло (усі обов'язкові):** `title` (рядок 1..100), `categoryId` (існуючий ID), `price` (число >= 0), `quantity` (ціле >= 0), `date` (`РРРР-ММ-ДД`).
* **Запит:** `{"title": "Енеїда", "categoryId": 1, "price": 180, "quantity": 10, "date": "2026-10-15"}`
* **Відповідь `201`:** `{"id": 2, "title": "Енеїда", "categoryId": 1, "price": 180, "quantity": 10, "date": "2026-10-15"}`
* **Помилки:** `400` (`validation failed` з `details` по кожному проблемному полю).

### `GET /api/products/:id`
* **Призначення:** Отримання товару за `id`.
* **Параметри шляху:** `id` (ціле > 0).
* **Відповідь `200`:** `{"id": 2, "title": "Енеїда", "categoryId": 1, "price": 180, "quantity": 10, "date": "2026-10-15"}`
* **Помилки:** `400` (некоректний `id`), `404` (`Product not found`).

### `PUT /api/products/:id`
* **Призначення:** Повна заміна товару.
* **Параметри шляху:** `id` (ціле > 0). **Тіло:** усі поля (`title`, `categoryId`, `price`, `quantity`, `date`) обов'язкові.
* **Запит:** `{"title": "Енеїда (нове вид.)", "categoryId": 1, "price": 320, "quantity": 5, "date": "2026-11-01"}`
* **Відповідь `200`:** `{"id": 2, "title": "Енеїда (нове вид.)", "categoryId": 1, "price": 320, "quantity": 5, "date": "2026-11-01"}`
* **Помилки:** `400` (некоректний `id` або `validation failed`), `404` (`Product not found`).

### `PATCH /api/products/:id`
* **Призначення:** Часткове оновлення переданих полів товару.
* **Параметри шляху:** `id` (ціле > 0). **Тіло:** будь-які з `title`, `categoryId`, `price`, `quantity`, `date`.
* **Запит:** `{"price": 299.5, "quantity": 4}`
* **Відповідь `200`:** `{"id": 2, "title": "Енеїда (нове вид.)", "categoryId": 1, "price": 299.5, "quantity": 4, "date": "2026-11-01"}`
* **Помилки:** `400` (некоректний `id` або `validation failed`), `404` (`Product not found`).

### `DELETE /api/products/:id`
* **Призначення:** Видалення товару.
* **Параметри шляху:** `id` (ціле > 0).
* **Відповідь `204`:** порожнє тіло.
* **Помилки:** `400` (некоректний `id`), `404` (`Product not found`).