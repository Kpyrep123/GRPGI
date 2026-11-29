# Проверка задержек игровых встреч v329

Эта версия добавляет диагностику в существующий `state()`. Правила, транзакции,
квитанции, SQL и формат ответа сохранены. Оптимизация выполняется после замеров.
Неавторизованный запрос к endpoint встреч измеряет отказ авторизации, а не загрузку встреч.

## Установка

В PowerShell из репозитория, после слияния PR. Используйте уже настроенную
переменную `$RaidServer` своего сервера; адрес и имя SSH-пользователя здесь не приводятся.

```powershell
git pull
scp pocketbase/pb_hooks/grpgi_planning_v316.js "${RaidServer}:/opt/pocketbase/pb_hooks/"
ssh $RaidServer "mkdir -p /etc/systemd/system/pocketbase.service.d && printf '[Service]\nEnvironment=GRPGI_PLANNING_TIMINGS=1\n' > /etc/systemd/system/pocketbase.service.d/planning-timings-v329.conf && systemctl daemon-reload && systemctl restart pocketbase"
```

Не меняйте порт PocketBase: в текущей установке приложение использует 8090.
Миграции и сборка hooks не нужны; выключенные рейды запускать не требуется.

## Как получить замеры

1. Откройте «Задания» в приложении или на сайте под своей обычной сессией.
2. Дождитесь результата первой загрузки.
3. Нажмите «Обновить» один раз и дождитесь результата.
4. Оставьте раздел открытым на 20 секунд, чтобы прошёл фоновый запрос
   `since` (он отличается от принудительного полного обновления).
5. Выполните:

```powershell
ssh $RaidServer "journalctl -u pocketbase --since '5 minutes ago' --no-pager" | Select-String 'GRPGI planning timings v329'
```

Передайте строки из журнала целиком, время ожидания на экране и укажите:
сайт или Electron. Не передавайте cookie, пароли и X-GRPGI-Session.

Если строк нет, проверьте загрузку нового файла, время теста и вывод:
```powershell
ssh $RaidServer "systemctl status pocketbase --no-pager"
ssh $RaidServer "systemctl show pocketbase -p Environment"
```
Проверяйте Environment локально; не публикуйте весь вывод, в нём могут быть другие переменные.
Приложение не развёртывается и серверные измерения не выполняются автоматически при создании PR.

## Значение полей журнала

| Поле | Что измеряет |
| --- | --- |
| authMs | Проверка сессии и доступности профиля |
| transactionEnterMs | Вход в callback транзакции, включая ожидание/настройку, которые PocketBase выполнил до него |
| reserveWriterMs | Первые INSERT/UPDATE часов встреч; включает их работу и возможное ожидание права записи |
| viewerProfileMs | Загрузка профиля текущего участника |
| playersReadMs / playersParseMs | Чтение и разбор профилей участников |
| taskSource | entity-index: индекс сущностей; snapshot: полный снимок мира |
| tasksLoadMs | Получение заданий по использованному пути |
| sessionsReadMs / sessionsParseMs | Чтение и разбор встреч |
| advanceMs | Обновление просроченных статусов, включая уведомления |
| revisionMs | Чтение ревизии, канонизация и хеширование |
| payloadMs | Сборка доступных встреч, голосов и состава; отсутствует при unchanged |
| transactionMs | Полное время вызова runInTransaction |
| beforeResponseMs | Время от входа в state до построения HTTP-ответа |
| responseBuildMs | Время синхронного e.json; не время доставки через сеть |
| handlerMs | Полное время обработчика до возврата/ошибки |
| unchanged / failed | Краткий ответ без изменений / завершение ошибкой |
| requestId | Случайный идентификатор для различения строк |

Вложенные показатели перекрываются: например, tasksLoadMs входит в contextMs,
а contextMs — в transactionMs. Складывать все поля нельзя.
Date.now даёт миллисекундную точность, поэтому быстрые этапы могут иметь 0.
Время до вызова state (очередь приложения, reverse proxy, сеть) не входит в handlerMs.
reserveWriterMs не является чистым временем блокировки SQLite.

Большое transactionEnterMs или reserveWriterMs — основание проверять конкурирующих
писателей; само по себе оно не доказывает блокировку.
Большое tasksLoadMs при snapshot — основание проверять путь индекса.
Большое advanceMs — основание проверять обновление статусов и очередь уведомлений.
Если handlerMs мало, а экран ждёт долго, следующий шаг — сравнить сетевой запрос
встреч с логом и проверить работу клиента/proxy.

Дополнительно можно сравнить сетевые накладные расходы на дешёвом endpoint здоровья.
Он НЕ заменяет измерение авторизованного запроса встреч:

```powershell
ssh $RaidServer "curl -sS --max-time 15 -o /dev/null -w 'local http=%{http_code} first=%{time_starttransfer}s total=%{time_total}s\n' http://127.0.0.1:8090/api/health"
```

## После получения журнала

По умолчанию логируются только запросы от 1000 мс и ошибки.
Для краткого диагностического окна выше включается лог каждого запроса.
После сохранения журнала удалите только созданный здесь drop-in:

```powershell
ssh $RaidServer "rm -f /etc/systemd/system/pocketbase.service.d/planning-timings-v329.conf && systemctl daemon-reload && systemctl restart pocketbase"
```

## Проверки

```powershell
node tests/planning-diagnostics-v329.cjs
node tests/planning-v316.server.cjs
```

Первый тест выполняет настоящий production source с детерминированным адаптером
хоста и сравнивает его с точной исходной фикстурой: полные/unchanged ответы,
индекс/снимок, SQL, раздельные этапы и режимы логирования.
Он не является измерением настоящего SQLite/PocketBase.
В этой сессии такой тест выполнен в V8; полный PocketBase/SQLite-тест не запускался
из-за недоступной среды выполнения. Реальные времена рабочего сервера ещё не получены.
