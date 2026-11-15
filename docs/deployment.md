# Фронтенд на сервере Backend

15.11.2026 ветка `ocean-frontend-update`, ревизия приложения `60a70563`,
установлена на `192.168.1.93`. Backend продолжает слушать `8080`,
фронтенд — `0.0.0.0:3000`. Служба `ocean-frontend` включена в автозапуск.

## Устройство установки

- Node.js 22.21.1: `/opt/ocean-frontend/runtime/node-v22.21.1-linux-x64`.
- Поставки: `/opt/ocean-frontend/releases/<дата>-<ревизия>`.
- Текущая поставка: `/opt/ocean-frontend/current`, символическая ссылка.
- Переменные: `/etc/ocean-frontend.env`; [пример](../deploy/ocean-frontend.env.example).
- Systemd: `/etc/systemd/system/ocean-frontend.service`;
  [исходник](../deploy/ocean-frontend.service).
- Пользователь службы: `ocean-frontend`, без доступа к домашним каталогам.
  Файлы поставки принадлежат root; `.next/cache` доступен службе для записи.

Сборка подготовлена локально через `npm ci` и `npm run build`.
На сервер перенесены исходники, `public` и `.next`; зависимости установлены
через `npm ci --omit=dev`. Node установлен из официального архива с проверкой
SHA-256 по `SHASUMS256.txt`. Пакеты ОС Backend не менялись.

При новой поставке используйте согласованную версию Node, установите зависимости
по lock-файлу, выполните проверки из README и соберите приложение. Значение
`OCEAN_API_URL` должно совпадать при сборке и запуске: HTTP rewrites Next.js
сохраняются в сборке, а WebSocket relay читает переменную при запуске.
Создавайте отдельную папку поставки, сохраняйте предыдущую, переключайте
`current` и перезапускайте только `ocean-frontend`. Для отката верните ссылку
на предыдущую папку и перезапустите службу. У первой установки предыдущей
поставки нет. Сборку выполняйте из конкретного коммита рабочей ветки
`ocean-frontend-update`, опубликованного в GitHub. Перед переключением
проверьте `git rev-parse HEAD` в новой папке поставки.

```bash
sudo systemctl status ocean-frontend
sudo journalctl -u ocean-frontend -n 50 --no-pager
curl -f http://127.0.0.1:3000/documents >/dev/null
```

## Публичные адреса

На отдельном сервере Caddy:

```caddyfile
ocean.rowolfs.ru {
    reverse_proxy 192.168.1.93:8080
}

public.ocean.rowolfs.ru {
    reverse_proxy 192.168.1.93:3000
}
```

Оба домена направляются на сервер Caddy. Для фронтенда нужен HTTPS:
интерфейс использует браузерный `crypto.randomUUID`. Прямой HTTP по LAN
подходит для проверки доступности, а для работы используйте HTTPS либо
SSH-туннель на `localhost`.

```bash
ssh -N -L 13000:127.0.0.1:3000 deploy@192.168.1.93
```

Через туннель откройте `http://localhost:13000/documents`.

Браузер обращается к `/ocean-api` на адресе фронтенда. HTTP relay и WebSocket
relay отправляют запросы в `https://ocean.rowolfs.ru/api/v1`; токен пользователя
остаётся обязательным. Caddy поддерживает WebSocket upgrade автоматически.
Не направляйте `OCEAN_API_URL` на адрес самого фронтенда.

При первой установке TLS нового домена ещё не был настроен. Публичный адрес
`https://public.ocean.rowolfs.ru/` теперь отвечает по HTTPS. После переключения
поставки проверьте главную и `/documents` по этому адресу.

[Результаты интеграционной проверки](integration-check-2026-11-15.md).
