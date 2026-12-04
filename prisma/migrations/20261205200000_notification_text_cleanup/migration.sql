-- Bildirishnoma matnlarini tozalash: seed xabaridagi login/parol olib
-- tashlanadi, uzun tire oddiy "-" ga almashtiriladi. Faqat matn yangilanadi.
UPDATE "Notification"
SET "body" = 'OneShop ERP muvaffaqiyatli o''rnatildi.'
WHERE "title" = 'Tizim ishga tushdi' AND "body" LIKE '%admin123%';

UPDATE "Notification" SET "body" = REPLACE("body", ' — ', ' - ') WHERE "body" LIKE '% — %';
UPDATE "Notification" SET "title" = REPLACE("title", ' — ', ' - ') WHERE "title" LIKE '% — %';

-- "muddat 2026-12-04" -> "muddat 04.12.2026"
UPDATE "Notification"
SET "body" = regexp_replace("body", '(\d{4})-(\d{2})-(\d{2})', '\3.\2.\1', 'g')
WHERE "body" ~ '\d{4}-\d{2}-\d{2}';
