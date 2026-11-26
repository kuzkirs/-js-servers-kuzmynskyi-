## 1. Опис обраного API

Для дослідження обрано публічний API JSONPlaceholder ([https://jsonplaceholder.typicode.com](https://jsonplaceholder.typicode.com)), який повертає тестові JSON-дані.

Ресурси: /posts, /comments, /albums, /photos, /todos, /users, а також фільтрація через query-параметри (наприклад, /posts?userId=1).

Підтримувані HTTP-методи: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS.

Коди станів: у моїх запитах зустрілися 200 OK (успішне отримання даних і видалення), 404 Not Found (неіснуючий ресурс /posts/999999), а також 500 Internal Server Error при спробі розпарсити некоректний JSON у тілі POST-запиту (і зазвичай 201 Created за валідного POST).

## 2. Виконані HTTP-запити

### Запит 1. Отримання списку постів (GET /posts)
Запит: curl.exe -i [https://jsonplaceholder.typicode.com/posts](https://jsonplaceholder.typicode.com/posts)

Код стану: 200 OK

Важливі заголовки відповіді: Content-Type: application/json; charset=utf-8, Cache-Control: max-age=43200, etag: W/"6b80-Ybsq/K6GwwqrYkAsFxqDXGC7DoM"

Фрагмент тіла відповіді:
[
  {
    "userId": 1,
    "id": 1,
    "title": "sunt aut facere repellat provident occaecati excepturi optio reprehenderit",
    "body": "quia et suscipit\nsuscipit recusandae consequuntur expedita et cum\nreprehenderit molestiae ut ut quas totam\nnostrum rerum est autem sunt rem eveniet architecto"
  }
]

### Запит 2. Запит із query-параметром (GET /posts?userId=1)
Запит: curl.exe -i "[https://jsonplaceholder.typicode.com/posts?userId=1](https://jsonplaceholder.typicode.com/posts?userId=1)"

Код стану: 200 OK

Важливі заголовки відповіді: Content-Type: application/json; charset=utf-8, Cache-Control: max-age=43200, cf-cache-status: HIT

Фрагмент тіла відповіді:

[
  {
    "userId": 1,
    "id": 1,
    "title": "sunt aut facere repellat provident occaecati excepturi optio reprehenderit",
    "body": "quia et suscipit\nsuscipit recusandae consequuntur expedita et cum\nreprehenderit molestiae ut ut quas totam\nnostrum rerum est autem sunt rem eveniet architecto"
  },
  {
    "userId": 1,
    "id": 2,
    "title": "qui est esse"
  }
]

### Запит 3. Запит неіснуючого ресурсу (GET /posts/999999)
Запит: curl.exe -i [https://jsonplaceholder.typicode.com/posts/999999](https://jsonplaceholder.typicode.com/posts/999999)

Код стану: 404 Not Found

Важливі заголовки відповіді: Content-Type: application/json; charset=utf-8, etag: W/"2-vyGp6PvFo4RvsFtPoIWeCReyIC8", x-ratelimit-remaining: 3599985

Фрагмент тіла відповіді (порожній JSON-об'єкт):
 
{}

### Запит 4. POST-запит до /posts (перевірка обробки некоректного тіла запиту в PowerShell)
Запит: curl.exe -i -X POST [https://jsonplaceholder.typicode.com/posts](https://jsonplaceholder.typicode.com/posts) -H "Content-Type: application/json; charset=UTF-8" -d "{\"title\":\"Test note\",\"body\":\"Hello HTTP\",\"userId\":1}"

Код стану: 500 Internal Server Error

Важливі заголовки відповіді: Content-Type: text/html; charset=utf-8, Cache-Control: no-cache, cf-cache-status: DYNAMIC

Фрагмент тіла відповіді:

SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
    at JSON.parse (<anonymous>)
    at parse (/app/node_modules/body-parser/lib/types/json.js:89:19)

### Запит 5. Видалення ресурсу (DELETE /posts/1)
Запит: curl.exe -i -X DELETE [https://jsonplaceholder.typicode.com/posts/1](https://jsonplaceholder.typicode.com/posts/1)

Код стану: 200 OK

Важливі заголовки відповіді: Content-Type: application/json; charset=utf-8, Cache-Control: no-cache, x-ratelimit-remaining: 3599998

Фрагмент тіла відповіді (порожній JSON-об'єкт):

{}

## 3. Пояснення заголовків своїми словами

Content-Type - показує, у якому форматі та кодуванні передаються дані (наприклад, application/json; charset=utf-8 у звичайних відповідях або text/html; charset=utf-8 у відповіді з помилкою). Це допомагає клієнту або серверу правильно розпарсити тіло, а не вгадувати формат наосліп.

Cache-Control - визначає правила кешування відповіді: наприклад, max-age=43200 задає час життя кешу в секундах, а no-cache змушує щоразу звіряти актуальність даних із сервером.

x-ratelimit-remaining - показує залишок доступних запитів у поточному ліміті API (у моєму виводі було близько 3599985–3599999), щоб розуміти, чи не наближаємось до обмежень.