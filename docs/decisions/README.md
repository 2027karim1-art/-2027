# Architecture Decision Records (ADRs)

فهرس قرارات المعمارية في المشروع (`ADR-001` إلى `ADR-027`).

| الرقم | الملف | ملاحظة |
| --- | --- | --- |
| `ADR-001` | [ADR-001-database-architecture.md](ADR-001-database-architecture.md) | بنية قاعدة البيانات |
| `ADR-002` | [ADR-002-rls-tenant-isolation.md](ADR-002-rls-tenant-isolation.md) | عزل المستأجرين RLS |
| `ADR-003` | [ADR-003-permissions-model.md](ADR-003-permissions-model.md) | نموذج الصلاحيات |
| `ADR-004` | [ADR-004-vin-security-hardening.md](ADR-004-vin-security-hardening.md) | تحصين وحدة VIN |
| `ADR-005` | [ADR-005-accounting-engine-reconciliation.md](ADR-005-accounting-engine-reconciliation.md) | تسوية المحرك المحاسبي |
| `ADR-006` | [ADR-006-treasury-ledger-signs-reconciliation.md](ADR-006-treasury-ledger-signs-reconciliation.md) | تسوية إشارات دفتر الخزينة |
| `ADR-007` | [ADR-007-accounting-security-hardening.md](ADR-007-accounting-security-hardening.md) | تحصين الأمان المحاسبي |
| `ADR-008` | [ADR-008-accounting-accuracy-phase2.md](ADR-008-accounting-accuracy-phase2.md) | الدقة المحاسبية — المرحلة 2 |
| `ADR-009` | [ADR-009-accounting-report-type-classification-and-journal-guards.md](ADR-009-accounting-report-type-classification-and-journal-guards.md) | تصنيف التقارير وحرّاس القيود |
| `ADR-010` | [ADR-010-smart-import-keep-and-migrations-script.md](ADR-010-smart-import-keep-and-migrations-script.md) | الاستيراد الذكي وسكربت الترحيلات |
| `ADR-011` | [ADR-011-debt-module-security-and-correctness.md](ADR-011-debt-module-security-and-correctness.md) | أمان وصحة وحدة الديون |
| `ADR-012` | [ADR-012-trust-boundaries.md](ADR-012-trust-boundaries.md) | حدود الثقة |
| `ADR-013` | [ADR-013-security-gate.md](ADR-013-security-gate.md) | بوابة الأمان |
| `ADR-014` | [ADR-014-mobile-ux-foundation.md](ADR-014-mobile-ux-foundation.md) | أساسات تجربة الهاتف |
| `ADR-015` | [ADR-015-super-admin-platform-operations.md](ADR-015-super-admin-platform-operations.md) | عمليات مدير المنصة |
| `ADR-016` | [ADR-016-lint-debt-ceiling-and-phase1-cleanup.md](ADR-016-lint-debt-ceiling-and-phase1-cleanup.md) | سقف ديون الـ Lint |
| `ADR-017` | [ADR-017-debt-module-regression-restore-2026-09-22.md](ADR-017-debt-module-regression-restore-2026-09-22.md) | استعادة وحدة الديون |
| `ADR-018` | [ADR-018-debt-collection-phase1.md](ADR-018-debt-collection-phase1.md) | تحصيل الديون — المرحلة 1 |
| `ADR-019` | [ADR-019-debt-reminder-honesty-and-followup-actions.md](ADR-019-debt-reminder-honesty-and-followup-actions.md) | تذكيرات الديون وإجراءات المتابعة |
| `ADR-020` | [ADR-020-debt-work-queue-and-assignment.md](ADR-020-debt-work-queue-and-assignment.md) | قائمة عمل الديون والتكليف |
| `ADR-021` | [ADR-021-debt-template-library.md](ADR-021-debt-template-library.md) | مكتبة قوالب الديون |
| `ADR-022` | [ADR-022-multi-channel-debt-dispatch.md](ADR-022-multi-channel-debt-dispatch.md) | إرسال الديون متعدد القنوات |
| `ADR-023` | [ADR-023-sales-requisitions-hardening.md](ADR-023-sales-requisitions-hardening.md) | تحصين طلبات المبيعات |
| `ADR-024` | [ADR-024-bond-journal-posting-order-and-edge-cors.md](ADR-024-bond-journal-posting-order-and-edge-cors.md) | ترتيب ترحيل قيود السندات وCORS |
| `ADR-025` | [ADR-025-al-mizan-classic-identity.md](ADR-025-al-mizan-classic-identity.md) | هوية الميزان الكلاسيكية |
| `ADR-026` | [ADR-026-vin-idempotent-inventory.md](ADR-026-vin-idempotent-inventory.md) | إضافة المخزون المتكرر الآمنة لـ VIN (أُعيد ترقيمه من `ADR-005`) |
| `ADR-027` | [ADR-027-query-cache-and-zatca-hardening.md](ADR-027-query-cache-and-zatca-hardening.md) | توحيد ذاكرة الاستعلام وتحصين ZATCA (أُعيد ترقيمه من `ADR-007`) |

## تقارير التدقيق المؤرّخة (نُقلت خارج `decisions/`)

- [deep-audit-and-attic-2026-09-17.md](../audits/deep-audit-and-attic-2026-09-17.md) (كان يحمل خطأً البادئة `ADR-015`).
