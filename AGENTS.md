# VolleyPiter — правила работы

## Установка APK на телефон (важно)

Телефон `WP55Pro00010507`. Обычный `adb install` (потоковый) на нём **срывается** с `device offline` / `EOF`.

Правильный способ — только он:

```powershell
$adb="$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$proj='C:\Users\evsuj\AndroidStudioProjects\PiterVolley'
cmd /c "`"$adb`" -s WP55Pro00010507 wait-for-device"
cmd /c "`"$adb`" -s WP55Pro00010507 push `"$proj\app\build\outputs\apk\debug\app-debug.apk`" /data/local/tmp/vp.apk"
cmd /c "`"$adb`" -s WP55Pro00010507 shell pm install -r /data/local/tmp/vp.apk"
```

Запрещено:

- `adb install` (в любом виде, включая `--no-streaming`);
- `adb kill-server`, `adb start-server`, `adb reconnect`;
- повторные `adb devices`, циклы проверок и повторные попытки;
- любые другие команды adb до и во время установки.

Установку запускать **сразу после каждой сборки**, одним вызовом. Ждать отдельной команды не нужно. Если установка не прошла — сообщить и не повторять в цикле.

## Сборка

```powershell
$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'
cd C:\Users\evsuj\AndroidStudioProjects\PiterVolley
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --console=plain
```

Перед сборкой синхронизировать staging:

```powershell
robocopy <workspace>\pv-app\app <проект>\app /E /NFL /NDL /NJH /NJS /NP
```

`docs` копировать с `/XF data.json notice.json` — эти два файла не перезаписывать.

## Git

- Коммиты данных (`docs/data.json`) — только с префиксом `data:`.
- `docs/notice.json` — публикуется из приложения, коммит только с префиксом `notice:`.
- Push: `GIT_SSH_COMMAND='ssh -i "C:/Users/evsuj/.ssh/piter_volley" ...'`, затем `git pull --rebase` и `git push origin main`.

## Веб

- Кеш service worker: при изменениях `docs/app.js` или `docs/styles.css` поднимать `CACHE` в `docs/sw.js` (текущая версия — в первой строке файла).
- Деплой: коммит и push в `main`, GitHub Pages обновляется в течение минуты.
