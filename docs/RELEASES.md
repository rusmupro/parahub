# GitHub, версии и автообновление

- Репозиторий: **https://github.com/rusmupro/parahub**
- Боевой сайт: **https://parahub.ru**
- Actions: https://github.com/rusmupro/parahub/actions
- Релизы: https://github.com/rusmupro/parahub/releases

## Что происходит при обновлении

1. **Push в `main`** → workflow [CI & Deploy](../.github/workflows/ci-deploy.yml)
   запускает `node test/api.test.js` (80 проверок). Если тесты прошли, ubuntu-раннер
   отправляет файлы на прод через `rsync` по SSH и перезапускает `parahub`.
   `data/`, `shots/`, `parahub.env`, `tools/pw/` и бинарники не синхронизируются —
   база, видео и секреты на сервере остаются на месте.
2. **Тег `vX.Y.Z`** → workflow [Release](../.github/workflows/release.yml) берёт
   описание релиза из `CHANGELOG.md`, создаёт/обновляет GitHub Release и повторно
   синхронизирует описание репозитория и ссылку на сайт из `package.json`.
3. GitHub сам показывает свежий `README.md`, раздел Releases и историю коммитов — то есть
   описание и апдейты всегда лежат в репозитории и обновляются вместе с версией.

GitHub Actions использует один секрет репозитория:

| Секрет | Что это |
| --- | --- |
| `PARAHUB_SSH_KEY` | приватный SSH-ключ для входа на `root@5.42.110.164` |
| `PARAHUB_ADMIN_TOKEN` | OAuth-токен владельца (scope `repo`, `workflow`, `read:org`) для синхронизации описания репозитория и release notes |

В публичный репозиторий не попадают: `data/` (SQLite, медиа и пользовательские данные),
`shots/`, `parahub.env` с токенами Telegram/Яндекса, `tools/pw/`, `ffmpeg.exe`.

## Как выпустить новую версию

1. Внесите изменения и добавьте раздел в **самый верх** `CHANGELOG.md`, например:

   ```markdown
   ## [1.2.0] — 2026-12-25

   ### Добавлено
   - ...
   ```

2. Обновите версию в `package.json` и одновременно запустите публикацию:

   ```powershell
   $env:GITHUB_TOKEN = "<personal access token with repo + workflow>"
   node tools/github-publish.mjs --bump minor --message "Release 1.2.0"
   ```

   `--bump` принимает `patch`, `minor` или `major`. Скрипт сам:
   - поднимет версию в `package.json`;
   - загрузит актуальное дерево через GitHub Git Data API (локальный `git` не нужен);
   - обновит ветку `main`;
   - поставит тег `v1.2.0`;
   - опубликует GitHub Release с текстом из `CHANGELOG.md`;
   - обновит описание репозитория и ссылку на сайт.

3. После этого откройте вкладку Actions: `CI & Deploy` прогонит тесты и выложит
   обновление на https://parahub.ru, а `Release` обновит страницу релиза.

Без скрипта то же самое можно сделать обычным git-ом: `git tag v1.2.0 && git push origin main --tags`.
Для работы с GitHub можно выпустить токен в Settings → Developer settings → Personal access tokens →
Fine-grained tokens: права **Contents: Read and write**, **Workflows: Read and write**,
**Administration: Read and write** (для синхронизации описания).

## Первичная настройка

- В Settings → Secrets and variables → Actions созданы `PARAHUB_SSH_KEY` и `PARAHUB_ADMIN_TOKEN`.
- Ветка по умолчанию — `main`.
- Workflow даёт GitHub токену `GITHUB_TOKEN` право `contents: write` только внутри release-job.
- При смене версии также можно обновлять `package.json.description` — это описание
  репозитория (About).
