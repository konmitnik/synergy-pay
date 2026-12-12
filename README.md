# Трекер платежей студента (учебный прототип)

Веб-приложение для контроля оплаты обучения по семестрам: начисления, сроки
(1 сентября / 1 февраля), статусы «оплачено / ожидает / просрочено», сводка.
Разработано в рамках эксплуатационной практики (Университет «Синергия»,
направление 02.03.03). Все данные синтетические; реальные платежи не выполняются.

## Стек
- Backend: Go + Gin + GORM
- Frontend: React + TypeScript + Vite
- БД: PostgreSQL

## Запуск
1. Создать БД: `CREATE DATABASE synergy_pay;`
2. Backend (терминал 1):
```
cd backend
   $env:DB_PASSWORD = "пароль_postgres"   # PowerShell
   go run .
```
API: http://localhost:8080/api (проверка: /api/health)
3. Frontend (терминал 2):
```
cd frontend
   npm install
   npm run dev
```
UI: http://localhost:5173 (запросы /api проксируются на :8080)

Переменные окружения backend: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, PORT.
Таблицы создаются автоматически (GORM AutoMigrate), при пустой таблице добавляются демо-данные.

## API
| Метод | Путь | Назначение |
|---|---|---|
| GET | /api/payments | список; параметры q, status, semester, sort, dir |
| POST | /api/payments | создать начисление |
| PUT | /api/payments/:id | изменить / отметить оплату |
| DELETE | /api/payments/:id | удалить |
| GET | /api/summary | сводка: суммы, статусы, ближайший срок |
| GET | /api/health | проверка работоспособности |

## Планы развития
Агрегаты SQL вместо перебора, пагинация, аутентификация, версионные миграции,
автотесты (go test + Vitest), экспорт в CSV.