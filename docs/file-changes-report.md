# Проверки файлового API и синхронизации — 16.11.2026

Реализованы общий durable Storage журнал, HTTP change feed/manifest с ACL,
привязка snapshots к курсору и общий клиент Frontend. Новые функции ещё не
переключены на рабочих службах: перед перезапуском Frontend нужно согласование;
перезапуск Storage отзовёт действующие grants. Backend и Storage проверены
отдельными экземплярами на тех же VM с отдельными metadata/PG schema/проектами.
Production URL Backend остаётся HTTPS через Caddy; его маршрутизация не менялась.

## Автоматические проверки

- Storage: 39 SQLite/POSIX unit tests, включая FUSE/Backend общий cursor,
  pagination/retention, manifest, rename/delete, failed CAS, crash window после
  записи файла до journal commit, восстановление reset, snapshot watermarks.
  FakeControl в unit tests не моделирует ZFS.
- Backend: 127 tests с отдельными PostgreSQL схемами. Проверены folder/file ACL,
  скрытые страницы с продвижением cursor, rename через ACL boundary, unsupported
  Storage, owner-only snapshots, retry потерянного ACK и известный LockConflict.
- Frontend: TypeScript, ESLint и production build.
- Браузер: 5 сценариев plain text autosave/CAS/unknown outcome; 3 Office autosave,
  ввод во время сохранения и server-priority DOCX replacement; 12 сценариев
  `scripts/check-local-sync.cjs`, 3 сценария reload/отказ локальной записи/retry;
  6 сценариев полного закрытия браузера и Docker/FUSE change feed.

В основном сценарии проверены текст и binary, маркер, отсутствие его обновления
при простое, сохранение из Frontend, local upload, новые вложенные файлы/папки,
обе гонки editor/local, server CAS, локальное удаление с восстановлением,
серверное удаление файла и папки с удалением копии и pause/resume.
Исправлена гонка повторного собственного save event: после первого ACK поздний
дубликат не должен заменять более поздние локальные правки.

В одном предварительном запуске Office при пересоздании iframe зафиксирован
SDK page error `Asc is not defined`; повторный полный запуск всех трёх сценариев
прошёл без page errors. Ошибка не считается доказанно устранённой изменениями
file feed. Остальные финальные browser runs завершились без page errors.

## Реальный стенд

На Storage .90 поднят отдельный mTLS API на 8544 с отдельной metadata DB и
существующим ограниченным ZFS executor. На Backend .93 — отдельный API/worker
и PG schema в `ocean_backend_test`. Основные API/worker не перезапускались.
Тестовый Frontend работал локально через SSH tunnel к отдельному Backend;
production connection/Caddy/TLS не перенастраивались.

На Node .92 отдельный FUSE mount с отдельным scoped grant подключён в
временный Docker `python:3.12-slim`, без сети. Контейнер записал 24 файла;
их запись, последующее изменение и удаление получили реальные Storage journal,
Backend feed, браузер и локальная OPFS-копия. Другие контейнеры не останавливались.
Временный mount снят, его grant отозван.

За 5 секунд простоя: 0 GET content/stat и 0 manifest, только небольшие запросы
событий/истории сессий. После полного закрытия Chromium профиль сохранил
IndexedDB/handle. Состояние permission=prompt показало «Разрешить доступ»;
после клика серверные изменения применились за 814 мс без нового picker.
При permission=granted повторный запуск возобновил синхронизацию сам.

Snapshot API отверг создание с active test grant как известный LockConflict,
не остановив writer. После отзыва создан snapshot pair: оба dataset snapshots
подтверждены `zfs list`, snapshot cursor равен journal head. Попытка automatic
snapshot неизменившегося проекта вернула skipped.

## Границы

OS picker и permission states подменены для воспроизводимости. Файловые handles,
IndexedDB, запись/чтение и повторный запуск Chromium настоящие. Реальное сохранение
разрешения Windows/Chrome и системные file locks требуют ручной проверки.
Browser polls идут примерно раз в 2 секунды; отдельного ОС watcher/push нет.
Максимум файла 16 MiB, manifest 20 000 entries. Snapshot при active grants
откладывается; гарантированный RPO не обещается. Политика rollback только
зафиксирована в архитектуре, методов отката на этом этапе нет.

Runtime credentials, grant tokens и приватные конфиги не включены в Git.
