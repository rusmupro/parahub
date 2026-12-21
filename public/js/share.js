import { avatar, closeSheet, el, esc, icon, openSheet, toast } from './ui.js';

/**
 * "Поделиться анкетой" sheet: link + copy + messenger destinations.
 * The link points to a small server-rendered profile card that redirects
 * humans to /app#/u/:id and gives messengers Open Graph metadata.
 */
export function shareLinkFor(user) {
  return `${location.origin}/u/${encodeURIComponent(user.id)}`;
}

function getSharePlatform() {
  const ua = navigator.userAgent || '';
  const iPadOS = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || iPadOS;
  return { mobile };
}

function shareOptions({ url, title, text, message, mobile }) {
  const e = encodeURIComponent;
  const external = 'target="_blank" rel="noopener noreferrer"';
  const genericStatus =
    'Текст с ссылкой скопирован. Если мессенджер не открыл окно отправки — вставьте его в чат вручную.';

  return [
    {
      key: 'max',
      label: 'MAX',
      aria: mobile ? 'Отправить в MAX' : 'Открыть MAX',
      href: mobile ? `https://max.ru/:share?text=${e(message)}` : 'https://web.max.ru/',
      badge: 'MAX',
      attrs: external,
      status: mobile
        ? 'Текст с ссылкой скопирован. Если окно «Отправить в MAX» не появилось — вставьте его в чат вручную.'
        : 'MAX на компьютере пока не принимает текст из браузера. Текст с ссылкой скопирован — откройте чат в MAX и вставьте его (Ctrl+V).',
    },
    {
      key: 'telegram',
      label: 'Telegram',
      aria: 'Отправить в Telegram',
      // Open the Telegram app directly instead of loading the t.me web page.
      href: `tg://msg_url?url=${e(url)}&text=${e(text)}`,
      badge: icon('send'),
      attrs: '',
      status:
        'Текст с ссылкой скопирован. Если Telegram не открыл окно отправки — вставьте его в чат вручную.',
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      aria: 'Отправить в WhatsApp',
      href: `https://wa.me/?text=${e(message)}`,
      badge: 'WA',
      attrs: external,
      status: genericStatus,
    },
    {
      key: 'vk',
      label: 'VK',
      aria: 'Поделиться во ВКонтакте',
      href: `https://vk.com/share.php?url=${e(url)}&title=${e(title)}`,
      badge: 'VK',
      attrs: external,
      status: genericStatus,
    },
    {
      key: 'ok',
      label: 'OK',
      aria: 'Поделиться в Одноклассниках',
      href: `https://connect.ok.ru/offer?url=${e(url)}&title=${e(title)}`,
      badge: 'OK',
      attrs: external,
      status: genericStatus,
    },
    {
      key: 'sms',
      label: 'SMS',
      aria: 'Отправить по SMS',
      href: `sms:?body=${e(message)}`,
      badge: 'SMS',
      attrs: '',
      status: genericStatus,
    },
    {
      key: 'email',
      label: 'Почта',
      aria: 'Отправить по почте',
      href: `mailto:?subject=${e(title)}&body=${e(message)}`,
      badge: '@',
      attrs: '',
      status: genericStatus,
    },
  ];
}

export function openShareSheet(user) {
  if (!user?.id) return;

  const url = shareLinkFor(user);
  const headline = `${user.name}, ${user.age}`;
  const title = `${headline} — живое видео-знакомство в PARAHUB`;
  const text = `${headline}: живое видео-знакомство в PARAHUB. Смотри анкету:`;
  const message = `${text} ${url}`;
  const subtitle = [user.city, user.job].filter(Boolean).join(' · ') || 'живое видео-знакомство';
  const platform = getSharePlatform();
  const options = shareOptions({ url, title, text, message, mobile: platform.mobile });

  const optionHtml = options
    .map(
      (option) => `
      <a class="share-opt share-opt--${option.key}" href="${esc(option.href)}" aria-label="${esc(option.aria)}" title="${esc(option.aria)}" data-share-key="${option.key}" ${option.attrs}>
        <span class="share-opt__badge" aria-hidden="true">${option.badge}</span>
        <span class="share-opt__label">${esc(option.label)}</span>
      </a>`,
    )
    .join('');

  const node = el(`
    <section class="sheet sheet--share" data-autofocus="off">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('share')} Поделиться анкетой</h2>
        <p class="sheet__sub">Отправьте ссылку в удобный мессенджер — пусть увидят живое видео.</p>
      </header>
      <div class="sheet__body">
        <div class="share-card">
          ${avatar(user, { size: 46 })}
          <div class="share-card__text">
            <b>${esc(headline)}</b>
            <span>${esc(subtitle)}</span>
          </div>
          <span class="share-card__tag">живое видео</span>
        </div>

        <div class="share-link">
          <input class="input" readonly value="${esc(url)}" data-role="share-link" aria-label="Ссылка на анкету" />
          <button class="btn btn--sm share-copy" type="button" data-role="share-copy">Копировать</button>
        </div>

        <p class="share-label">Отправить</p>
        <div class="share-grid">
          ${optionHtml}
          <button class="share-opt share-opt--more" type="button" data-role="share-more" aria-label="Другие способы" title="Другие способы">
            <span class="share-opt__badge" aria-hidden="true">${icon('share')}</span>
            <span class="share-opt__label">Ещё</span>
          </button>
        </div>

        <div class="share-status" data-role="share-status" role="status" aria-live="polite" hidden></div>
        <p class="share-note">Ссылка откроет анкету ${esc(user.name)} в PARAHUB. Смотреть и лайкать можно без регистрации.</p>
        ${
          platform.mobile
            ? ''
            : '<p class="share-tip">На компьютере MAX откроется без автозаполнения — мы заранее скопируем текст с ссылкой, его нужно будет вставить в чат (Ctrl+V). В Telegram откроется окно выбора чата.</p>'
        }
      </div>
    </section>
  `);

  openSheet(node);

  const linkInput = node.querySelector('[data-role="share-link"]');
  const copyButton = node.querySelector('[data-role="share-copy"]');
  const statusEl = node.querySelector('[data-role="share-status"]');

  const showStatus = (messageText, tone = 'ok') => {
    statusEl.hidden = false;
    statusEl.dataset.tone = tone;
    statusEl.textContent = messageText;
  };

  linkInput.addEventListener('focus', () => linkInput.select());
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      copyButton.innerHTML = `${icon('check')} Скопировано`;
      copyButton.classList.add('is-copied');
      toast('Ссылка на анкету скопирована', 'ok');
      setTimeout(() => {
        if (!copyButton.isConnected) return;
        copyButton.textContent = 'Копировать';
        copyButton.classList.remove('is-copied');
      }, 2200);
    } catch {
      linkInput.focus();
      linkInput.select();
      toast('Скопируйте ссылку вручную', 'warn');
    }
  });

  // Before leaving for an app, put the prefilled message on the clipboard.
  // If a deep link does not open a share screen (desktop MAX, or MAX/Telegram
  // without the app), the user can simply paste the text into any chat.
  node.querySelectorAll('[data-share-key]').forEach((link) => {
    const option = options.find((item) => item.key === link.dataset.shareKey);
    if (!option) return;
    link.addEventListener('click', () => {
      navigator.clipboard
        .writeText(message)
        .then(() => showStatus(option.status))
        .catch(() =>
          showStatus(
            'Не удалось скопировать текст автоматически. Нажмите «Копировать» и вставьте ссылку в чат вручную.',
            'warn',
          ),
        );
    });
  });

  node.querySelector('[data-role="share-more"]').addEventListener('click', async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        closeSheet();
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      showStatus('Текст с ссылкой скопирован — вставьте его в любое приложение.');
    } catch {
      linkInput.focus();
      linkInput.select();
      showStatus('Не удалось скопировать автоматически. Скопируйте ссылку вручную.', 'warn');
    }
  });
}
