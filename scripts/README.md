# Scripts Reference

مرجع سريع للسكربتات الموجودة في `scripts/`، سواء المرتبطة بأوامر `package.json` أو سكربتات التشغيل اليدوي غير المرتبطة بأوامر `npm`.

## سكربتات يدوية / تشغيلية (غير مرتبطة بـ `package.json`)

| السكربت | الغرض | الاستخدام | ملاحظة |
| --- | --- | --- | --- |
| `audit-gate.ps1` | جمع أدلة التدقيق الأمني من قاعدة Supabase إلى `audit-evidence/` | `pwsh scripts/audit-gate.ps1 -ProjectRef <ref> -AccessToken <pat>` | القيمة الافتراضية للمشروع هي (`afsusfwkwlknnkaxbcot`) — ويمكن تمرير `SUPABASE_PROJECT_REF` أو `-ProjectRef` لتجاوزها. |
| `deploy-edge-functions.mjs` | نشر دوال Edge المحصّنة (14 دالة) | `SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<pat> node scripts/deploy-edge-functions.mjs [--dry-run]` | القيمة الافتراضية للمشروع هي (`afsusfwkwlknnkaxbcot`) — ويمكن تمرير `SUPABASE_PROJECT_REF` لتجاوزها. |
| `seed-lint-baseline.mjs` | إعادة بناء `lint-baseline.json` على دفعات متوازية | `node scripts/seed-lint-baseline.mjs [--chunk=60] [--workers=3]` | يُستخدم عند تحديث خط الأساس الذي يقرؤه `check-lint-ratchet.mjs`. |
| `run-security-canary.ps1` | تشغيل اختبار الكناري الأمني على قاعدة البيانات | `SUPABASE_DB_URL=postgres://... pwsh scripts/run-security-canary.ps1` | يعيد `0` عند النجاح، `1` عند فشل كناري، `2` عند خطأ اتصال. |
| `apply-migrations.mjs` | تطبيق ترحيلات SQL على Supabase عبر Management API | `SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<pat> node scripts/apply-migrations.mjs` | القيمة الافتراضية للمشروع هي (`afsusfwkwlknnkaxbcot`) — ويمكن تمرير `SUPABASE_PROJECT_REF` لتجاوزها. |
| `check-ts-baseline.ts` | فحص سقف أخطاء TypeScript مقابل `ts-error-baseline.txt` | يُشغَّل ضمن `npm run pre-push` | لا يتصل بالشبكة. |
| `check-lint-ratchet.mjs` | منع ارتفاع أخطاء ESLint عن `lint-baseline.json` | يُشغَّل ضمن `npm run pre-push` | لا يتصل بالشبكة. |

## سكربتات مرتبطة بأوامر `package.json`

| أمر npm | السكربت |
| --- | --- |
| `npm run scan:types` | `type-safety-scanner.ts` |
| `npm run check:i18n-keys` | `check-i18n-keys.mjs` |
| `npm run check:encoding` | `check-encoding.ts` |
| `npm run check:classes` | `check-contradicting-classes.mjs` |
| `npm run check:fonts` | `check-tiny-fonts.mjs` |
| `npm run check:layers` | `check-layer-boundaries.mjs` |
| `npm run check:migrations` | `check-migrations.mjs` |
| `npm run check:typed-rpcs` | `check-typed-rpcs.mjs` |
| `npm run check:sql-overloads` | `check-sql-overloads.mjs` |
| `npm run check:bundle` | `check-bundle-budget.mjs` |
| `npm run check:db:health` | `check-database-health.mjs` |
| `npm run check:lint-total` | `check-lint-total.mjs` |
| `npm run quality:report` | `quality-report.ts` |
| `npm run validate:barrels` | `validate-barrels.ts` |
| `npm run scan:orphans` | `orphan-scan.mjs` |
