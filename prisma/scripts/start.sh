#!/bin/sh
# Production start: migratsiya -> seed -> server.
# railway.toml va Dockerfile shu skriptni ishlatadi.
set -e

# 20261203100000_finance_transactions_full production'da bir marta yiqilib
# qolgan (P3009) va shundan keyin har deploy to'xtab qolardi. Migratsiya endi
# idempotent, shuning uchun "failed" holatda bo'lsa uni qayta urinishga
# ochamiz. Migratsiya qo'llangan yoki hali yo'q bo'lsa, bu buyruq xato
# beradi va jim o'tkazib yuboriladi.
npx prisma migrate resolve --rolled-back 20261203100000_finance_transactions_full >/dev/null 2>&1 \
  && echo "[start] yiqilgan migratsiya qayta urinish uchun ochildi" || true

npx prisma migrate deploy

npx prisma db seed || echo "[start] Seed xato berdi - server baribir ishga tushadi"

exec node server.js
