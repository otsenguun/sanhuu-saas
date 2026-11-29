# Эхний ээлж (Iteration 1) — Суурь + Ерөнхий журнал

Хувийн төсөл, ганц хөгжүүлэгч + AI агентууд. Бүгд локал дээр ажиллана.
Нийт төлөвлөгөө: [PLAN.md](PLAN.md)

## Зорилго
Эхний ээлжийн төгсгөлд дараах урсгал ажиллана:
**Бүртгүүлэх → нэвтрэх → компани үүсгэх (дансны төлөвлөгөө автоматаар үүснэ) → журналын бичилт оруулах → батлах / буцаах → гүйлгээ баланс, ерөнхий дэвтэр харах.**

## Технологи (сонгосон)
| | |
|---|---|
| Monorepo | npm workspaces: `packages/shared`, `apps/api`, `apps/web` |
| Backend | NestJS 11 + Drizzle ORM + PostgreSQL 18 (локал Windows service) |
| Frontend | React 19 + Vite + Tailwind 4 + TanStack Query + React Router + react-hook-form |
| Гэрээ (contract) | `@sanhuu/shared` — zod schema-аар API-ийн request/response, мөнгөний helper (decimal.js) |
| Тест | API: Jest (+ supertest e2e, жинхэнэ PostgreSQL), shared/web: Vitest |

## Үндсэн дүрэм
- Мөнгө: DB-д `numeric(19,2)`, JSON-д string `"1234.50"`, тооцоо `decimal.js`. **float хориглоно.**
- Tenant: бүх request `X-Company-Id` header. DB үйлдэл бүр `DbService.withTenant()` дотор + PostgreSQL RLS.
- Батлагдсан бичилтийг засахгүй, устгахгүй — зөвхөн сторно (буцаалт).
- UI бүхэлдээ монгол хэлээр.

## Ажлын хуваарь

### Алхам 0 — Суурь (Claude, ✅ хийгдсэн)
Monorepo, PostgreSQL суулгац, `@sanhuu/shared` гэрээ (auth, company, ledger), NestJS-ийн DB service,
tenant guard-ын interface (dev stub), модулиудын хоосон бүтэц, Vite + Tailwind.

### Алхам 1 — 3 агент зэрэг ажиллана
Агент бүр **зөвхөн өөрийн хавтаст** бичнэ. Гэрээ (`packages/shared`) болон бусдын хавтсыг өөрчлөхгүй.

| Агент | Хавтас | Ажил | Хүлээн авах шалгуур |
|---|---|---|---|
| **A. Platform** | `apps/api/src/platform/**`, `src/db/schema/platform.ts`, `apps/api/scripts/**` | Бүртгэл, нэвтрэлт (argon2, JWT access + refresh cookie rotation), `/auth/me`, компани CRUD + гишүүнчлэл/эрх, `company.created` event, жинхэнэ `AuthGuard`/`CompanyGuard`, DB role (`sanhuu_app`) + RLS скрипт | e2e тест: бүртгэл/нэвтрэлт/refresh/logout; өөр компанийн өгөгдөлд хандахад 403; RLS тусгаарлалтын тест |
| **B. Ledger** | `apps/api/src/modules/ledger/**`, `src/db/schema/ledger.ts` | Монгол стандарт дансны төлөвлөгөөний seed (JSON), данс CRUD, тайлант үе (12 сар), журнал (draft/post/reverse, дугаарлалт), үе хаах, гүйлгээ баланс, ерөнхий дэвтэр | Unit + e2e тест: Дт≠Кт → алдаа; хаалттай үе → алдаа; сторно зөв; гүйлгээ баланс тэнцэнэ; бүлэг дансны нэгтгэл зөв |
| **C. Web** | `apps/web/**` | Нэвтрэх/бүртгүүлэх, компани үүсгэх/сонгох, sidebar layout, дансны төлөвлөгөө (мод), журналын жагсаалт + бичилтийн форм (Дт/Кт тэнцлийн заалт), гүйлгээ баланс, ерөнхий дэвтэр | `typecheck` + `build` давна; mock горимоор (API-гүйгээр) бүх дэлгэц ажиллана |

### Алхам 2 — Нэгтгэл (Claude)
Initial migration үүсгэх, RLS скрипт ажиллуулах, web-ийг жинхэнэ API-тай холбох,
урсгалыг эхнээс нь дуустал шалгах, git commit.

## Локал ажиллуулах
```bash
npm install
npm run build:shared
# apps/api/.env-ийг .env.example-аас хуулна
cd apps/api
npm run db:migrate   # drizzle/ migration-уудыг хэрэглэнэ (admin холболтоор)
npm run db:setup     # sanhuu_app role, эрх, RLS (migration бүрийн дараа заавал)
cd ../..
npm run dev:api      # http://localhost:3000/api/health
npm run dev:web      # http://localhost:5173
```
PostgreSQL: `localhost:5432`, superuser `postgres` / `sanhuu_dev_2026` (зөвхөн локал хөгжүүлэлтэд).

**Schema өөрчлөх:** `src/db/schema/*.ts` засаад `npm run db:generate` → `db:migrate` → `db:setup`.
`drizzle-kit push`-ийг өгөгдөлтэй DB дээр ашиглахгүй (composite FK-тай үед constraint-уудыг буруу дарааллаар устгаж унадаг).

**Тест (apps/api):** `npx jest` (unit), `npm run test:e2e` (platform, ledger, partners, treasury — тус бүр өөрийн `*_test` DB-тэй).

## Дараагийн ээлжүүд
| # | Агуулга |
|---|---|
| 2 | Харилцагч (регистрээр хайх), касс, харилцах (банк), гүйлгээний загвар (posting rules) |
| 3 | Авлага/өглөг, борлуулалт/худалдан авалт, НӨАТ |
| 4 | e-barimt PosAPI 3.0 |
| 5 | Захиалга (subscription) + QPay, багцын эрх |
| 6 | СБТ, ОДТ тайлан, Excel импорт/экспорт, эхний үлдэгдэл → **хаалттай beta** |
| 7+ | Бараа материал, үндсэн хөрөнгө, цалин, валют, сургалтын горим |
