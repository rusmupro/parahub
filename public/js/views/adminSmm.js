import { api } from '../api.js';
import { esc, icon, toast } from '../ui.js';

let activeSmmCleanup = null;
const DRAFT_KEY = 'parahub.smm.draft.v1';

function savedDraft() {
  try {
    const value = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
    return {
      text: typeof value.text === 'string' ? value.text : '',
      mediaUrl: typeof value.mediaUrl === 'string' ? value.mediaUrl : '',
    };
  } catch {
    return { text: '', mediaUrl: '' };
  }
}

function rememberDraft(text, mediaUrl) {
  try {
    if (!text && !mediaUrl) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, mediaUrl }));
  } catch {
    /* localStorage may be unavailable; the editor still works in memory */
  }
}

function when(ts) {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Moscow',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

const POST_STATUS = {
  draft: 'Черновик',
  publishing: 'Публикуется',
  published: 'Опубликован',
  partial: 'Опубликован частично',
  failed: 'Ошибка публикации',
};

const DELIVERY_STATUS = {
  pending: 'Отправляется',
  published: 'Опубликовано',
  failed: 'Ошибка',
};

function networkMarkup(connection, selected) {
  const state = connection.ready ? 'ready' : connection.configured ? 'waiting' : 'off';
  const statusText = connection.ready ? 'Готово' : connection.configured ? 'Нужен доступ' : 'Не подключено';
  const detail = [connection.target ? `<b>${esc(connection.target)}</b>` : '', connection.title ? esc(connection.title) : '']
    .filter(Boolean)
    .join(' · ');
  return `
    <label class="smm-network smm-network--${state}">
      <input type="checkbox" data-smm-network value="${esc(connection.id)}" ${selected.has(connection.id) ? 'checked' : ''} ${connection.ready ? '' : 'disabled'} />
      <span class="smm-network__check" aria-hidden="true"></span>
      <span class="smm-network__body">
        <span class="smm-network__top"><strong>${esc(connection.label)}</strong><i>${statusText}</i></span>
        ${detail ? `<span class="smm-network__target">${detail}</span>` : ''}
        <span class="smm-network__detail">${esc(connection.detail || '')}</span>
        ${connection.error ? `<span class="smm-network__error">${esc(connection.error)}</span>` : ''}
      </span>
    </label>`;
}

function deliveryMarkup(delivery) {
  if (delivery.status === 'published') {
    if (delivery.externalUrl) {
      return `<a class="smm-chip smm-chip--ok" href="${esc(delivery.externalUrl)}" target="_blank" rel="noopener">${esc(delivery.label)} · опубликовано ↗</a>`;
    }
    return `<span class="smm-chip smm-chip--ok">${esc(delivery.label)} · опубликовано</span>`;
  }
  const text = `${delivery.label} · ${delivery.status === 'failed' ? 'ошибка' : 'ожидает'}`;
  return `<span class="smm-chip smm-chip--${delivery.status === 'failed' ? 'bad' : 'wait'}">${esc(text)}</span>`;
}

function postMarkup(post) {
  const deliveries = post.deliveries?.length
    ? `<div class="smm-post__deliveries">${post.deliveries.map(deliveryMarkup).join('')}</div>`
    : '';
  const errors = (post.deliveries || [])
    .filter((delivery) => delivery.status === 'failed')
    .map((delivery) => `<p class="smm-post__error">${esc(delivery.label)}: ${esc(delivery.error || 'не удалось опубликовать')}</p>`)
    .join('');
  return `
    <article class="smm-post smm-post--${esc(post.status)}">
      <header class="smm-post__top">
        <span class="smm-status smm-status--${esc(post.status)}">${esc(POST_STATUS[post.status] || post.status)}</span>
        <time>${esc(when(post.createdAt))}</time>
      </header>
      <p class="smm-post__text">${esc(post.text)}</p>
      ${deliveries}
      ${errors}
      ${post.status === 'draft' ? `<button class="admin-btn admin-btn--small" type="button" data-smm-load="${esc(post.id)}">Открыть черновик</button>` : ''}
    </article>`;
}

function historyMarkup(posts) {
  if (!posts.length) {
    return '<p class="admin-empty">Публикаций пока нет. Надиктуйте первый пост и отправьте его в канал.</p>';
  }
  return `<div class="smm-posts">${posts.map(postMarkup).join('')}</div>`;
}

export async function mountAdminSmm(root) {
  if (!root) return;
  activeSmmCleanup?.();
  let alive = true;
  let recognition = null;
  let listening = false;
  let voiceBase = '';
  let state = {
    connections: [],
    posts: [],
    selected: new Set(),
    text: '',
    mediaUrl: '',
  };
  const initialDraft = savedDraft();
  state.text = initialDraft.text;
  state.mediaUrl = initialDraft.mediaUrl;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  root.innerHTML = `
    <section class="admin-section admin-smm" aria-labelledby="admin-smm-title">
      <div class="admin-section__head">
        <div>
          <p class="admin-kicker">голос → пост → площадки</p>
          <h2 id="admin-smm-title">${icon('sparkles')}SMM-студия</h2>
        </div>
        <button class="admin-btn admin-btn--small" type="button" data-smm-refresh>${icon('refresh')}Проверить подключения</button>
      </div>
      <p class="admin-lead">Надиктуйте пост голосом или напишите текст, выберите площадки и опубликуйте. Голосовой ввод работает в Chrome и Edge — включите микрофон по запросу браузера.</p>
      <div class="smm-networks" data-smm-networks></div>
      <div class="smm-studio">
        <div class="smm-writer">
          <div class="smm-writer__top">
            <label for="smm-text">Текст поста</label>
            <span class="smm-counter" data-smm-counter>0 / 4096</span>
          </div>
          <div class="smm-toolbar">
            <button class="smm-voice" type="button" data-smm-voice ${SpeechRecognition ? '' : 'disabled'}>
              ${icon('mic')}<span data-smm-voice-label>Начать голосовой ввод</span>
            </button>
            <span class="smm-voice-status" data-smm-voice-status>${SpeechRecognition ? 'Нажмите и говорите' : 'Голосовой ввод не поддерживается этим браузером'}</span>
          </div>
          <textarea id="smm-text" data-smm-text maxlength="4096" rows="9" placeholder="Например: Запустили живые видео-знакомства PARAHUB. Вместо фото — 10 секунд с камеры…">${esc(state.text)}</textarea>
          <details class="smm-media">
            <summary>${icon('image')} Изображение для Instagram <span>(необязательно)</span></summary>
            <label for="smm-media-url">Публичная HTTPS-ссылка на изображение</label>
            <input id="smm-media-url" type="url" data-smm-media placeholder="https://parahub.ru/img/og-cover.jpg" value="${esc(state.mediaUrl)}" />
            <p>Если оставить поле пустым, Instagram-публикация возьмёт обложку PARAHUB. Для Telegram и ВКонтакте используется текст поста.</p>
          </details>
          <div class="smm-preview" aria-label="Предпросмотр поста">
            <span class="smm-preview__label">Предпросмотр</span>
            <div class="smm-preview__card">
              <div class="smm-preview__brand"><img src="/img/logo-mark.svg" alt="" width="22" height="22" />PARAHUB <i>канал</i></div>
              <p data-smm-preview-text></p>
              <div class="smm-preview__foot">SMM-студия · сейчас</div>
            </div>
          </div>
        </div>
        <aside class="smm-side">
          <b class="smm-side__title">Куда публикуем</b>
          <div class="smm-choose" data-smm-platforms></div>
          <p class="smm-side__note" data-smm-publish-note></p>
          <div class="smm-actions">
            <button class="admin-btn smm-publish" type="button" data-smm-publish>${icon('send')}Опубликовать</button>
            <button class="admin-btn admin-btn--small" type="button" data-smm-draft>Сохранить черновик</button>
          </div>
          <p class="smm-hint">Перед отправкой проверьте текст. Публикация уходит в выбранные официальные каналы через API площадок.</p>
        </aside>
      </div>
      <div data-smm-result></div>
      <div class="smm-history">
        <div class="admin-section__head"><h2>${icon('send')}История публикаций</h2></div>
        <div data-smm-history><p class="admin-empty">Загрузка…</p></div>
      </div>
    </section>`;

  const networksEl = root.querySelector('[data-smm-networks]');
  const platformsEl = root.querySelector('[data-smm-platforms]');
  const textarea = root.querySelector('[data-smm-text]');
  const mediaInput = root.querySelector('[data-smm-media]');
  const voiceButton = root.querySelector('[data-smm-voice]');
  const voiceLabel = root.querySelector('[data-smm-voice-label]');
  const voiceStatus = root.querySelector('[data-smm-voice-status]');
  const previewEl = root.querySelector('[data-smm-preview-text]');
  const counter = root.querySelector('[data-smm-counter]');
  const publishButton = root.querySelector('[data-smm-publish]');
  const noteEl = root.querySelector('[data-smm-publish-note]');
  const resultEl = root.querySelector('[data-smm-result]');
  const historyEl = root.querySelector('[data-smm-history]');
  const refreshButton = root.querySelector('[data-smm-refresh]');

  function selectedConnections() {
    return state.connections.filter((item) => state.selected.has(item.id) && item.ready);
  }

  function updateComposer() {
    state.text = textarea.value;
    state.mediaUrl = mediaInput.value.trim();
    rememberDraft(state.text, state.mediaUrl);
    const chosen = selectedConnections();
    const limit = chosen.length ? Math.min(...chosen.map((item) => item.maxText)) : 4096;
    counter.textContent = `${state.text.length} / ${limit}`;
    counter.classList.toggle('is-over', state.text.length > limit);
    previewEl.textContent = state.text.trim() || 'Здесь появится текст будущего поста.';
    previewEl.classList.toggle('is-empty', !state.text.trim());
    const over = state.text.length > limit;
    publishButton.disabled = !chosen.length || !state.text.trim() || over;
    noteEl.textContent = !state.connections.some((item) => item.ready)
      ? 'Пока нет готовых площадок. Добавьте бота в администраторы канала или подключите API.'
      : !chosen.length
        ? 'Выберите хотя бы одну готовую площадку.'
        : over
          ? `Текст длиннее лимита ${chosen.find((item) => item.maxText === limit)?.label || ''} — сократите его.`
          : `Будет опубликовано: ${chosen.map((item) => item.label).join(', ')}.`;
  }

  function renderConnections() {
    if (!state.connections.length) {
      networksEl.innerHTML = '<p class="admin-empty">Не удалось получить список площадок.</p>';
      platformsEl.innerHTML = '';
      updateComposer();
      return;
    }
    networksEl.innerHTML = state.connections.map((item) => networkMarkup(item, state.selected)).join('');
    platformsEl.innerHTML = state.connections
      .map(
        (item) => `
          <label class="smm-choice ${item.ready ? '' : 'is-disabled'}">
            <input type="checkbox" data-smm-network-toggle value="${esc(item.id)}" ${state.selected.has(item.id) ? 'checked' : ''} ${item.ready ? '' : 'disabled'} />
            <span>${esc(item.label)}</span>
            <i>${item.ready ? 'готово' : item.configured ? 'нужен доступ' : 'не подключено'}</i>
          </label>`,
      )
      .join('');
    root.querySelectorAll('input[data-smm-network]').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        const key = checkbox.value;
        if (checkbox.checked) state.selected.add(key);
        else state.selected.delete(key);
        syncSelection();
      });
    });
    root.querySelectorAll('input[data-smm-network-toggle]').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        const key = checkbox.value;
        if (checkbox.checked) state.selected.add(key);
        else state.selected.delete(key);
        syncSelection();
      });
    });
  }

  function syncSelection() {
    root.querySelectorAll('input[data-smm-network]').forEach((checkbox) => {
      checkbox.checked = state.selected.has(checkbox.value);
    });
    root.querySelectorAll('input[data-smm-network-toggle]').forEach((checkbox) => {
      checkbox.checked = state.selected.has(checkbox.value);
    });
    updateComposer();
  }

  function renderPosts() {
    historyEl.innerHTML = historyMarkup(state.posts);
    historyEl.querySelectorAll('[data-smm-load]').forEach((button) => {
      button.addEventListener('click', () => {
        const post = state.posts.find((item) => item.id === button.dataset.smmLoad);
        if (!post) return;
        textarea.value = post.text;
        mediaInput.value = post.mediaUrl || '';
        updateComposer();
        textarea.focus();
        toast('Черновик открыт в редакторе');
        root.querySelector('.smm-writer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function renderResult(post) {
    if (!post) {
      resultEl.innerHTML = '';
      return;
    }
    const ok = post.status === 'published';
    const partial = post.status === 'partial';
    resultEl.innerHTML = `
      <div class="smm-result ${ok ? 'smm-result--ok' : partial ? 'smm-result--partial' : 'smm-result--bad'}">
        <b>${ok ? 'Пост опубликован' : partial ? 'Пост опубликован не везде' : 'Не удалось опубликовать'}</b>
        <span>${ok ? 'Можно создавать следующий.' : 'Проверьте ошибки площадок ниже и попробуйте ещё раз.'}</span>
      </div>`;
  }

  async function load(showLoading = false) {
    if (showLoading) {
      refreshButton.disabled = true;
      refreshButton.innerHTML = `${icon('refresh')}Проверяю…`;
    }
    try {
      const data = await api.get('/api/admin/smm');
      if (!alive) return;
      state.connections = data.connections || [];
      state.posts = data.posts || [];
      const wasEmpty = state.selected.size === 0;
      state.selected = new Set(
        wasEmpty
          ? state.connections.filter((item) => item.ready).map((item) => item.id)
          : [...state.selected].filter((id) => state.connections.some((item) => item.id === id && item.ready)),
      );
      renderConnections();
      renderPosts();
      updateComposer();
    } catch (error) {
      if (!alive) return;
      networksEl.innerHTML = `<p class="admin-empty">Не удалось загрузить SMM-студию: ${esc(error.message || 'ошибка')}</p>`;
      historyEl.innerHTML = '';
    } finally {
      if (alive) {
        refreshButton.disabled = false;
        refreshButton.innerHTML = `${icon('refresh')}Проверить подключения`;
      }
    }
  }

  function stopVoice() {
    listening = false;
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
    }
    voiceButton.classList.remove('is-listening');
    voiceButton.setAttribute('aria-pressed', 'false');
    voiceLabel.textContent = 'Начать голосовой ввод';
    voiceStatus.textContent = 'Нажмите и говорите';
  }

  function startVoice() {
    if (!SpeechRecognition) {
      toast('Голосовой ввод доступен в Chrome и Edge', 'error', 3600);
      return;
    }
    if (listening) {
      stopVoice();
      return;
    }
    try {
      recognition = new SpeechRecognition();
      recognition.lang = 'ru-RU';
      recognition.continuous = true;
      recognition.interimResults = true;
      voiceBase = textarea.value.trim();
      listening = true;
      voiceButton.classList.add('is-listening');
      voiceButton.setAttribute('aria-pressed', 'true');
      voiceLabel.textContent = 'Остановить запись';
      voiceStatus.textContent = 'Слушаю… говорите';
      recognition.onresult = (event) => {
        let interim = '';
        let finalPart = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const phrase = event.results[index][0].transcript;
          if (event.results[index].isFinal) finalPart += phrase.trim() + ' ';
          else interim += phrase;
        }
        if (finalPart.trim()) voiceBase = [voiceBase.trim(), finalPart.trim()].filter(Boolean).join(' ');
        textarea.value = [voiceBase.trim(), interim.trim()].filter(Boolean).join(' ');
        updateComposer();
        voiceStatus.textContent = interim ? 'Слушаю…' : 'Записываю…';
      };
      recognition.onerror = (event) => {
        const code = event.error || '';
        const message =
          code === 'not-allowed' || code === 'service-not-allowed'
            ? 'Нет доступа к микрофону — разрешите его в браузере'
            : code === 'no-speech'
              ? 'Речь не распознана — попробуйте ещё раз'
              : code === 'network'
                ? 'Распознавание речи недоступно — проверьте сеть'
                : 'Не удалось распознать речь';
        voiceStatus.textContent = message;
        toast(message, 'error', 3600);
      };
      recognition.onend = () => {
        const wasListening = listening;
        listening = false;
        recognition = null;
        voiceButton.classList.remove('is-listening');
        voiceButton.setAttribute('aria-pressed', 'false');
        voiceLabel.textContent = 'Начать голосовой ввод';
        if (wasListening) voiceStatus.textContent = 'Нажмите и говорите';
      };
      recognition.start();
    } catch {
      listening = false;
      voiceButton.classList.remove('is-listening');
      voiceStatus.textContent = 'Не удалось запустить распознавание';
    }
  }

  textarea.addEventListener('input', updateComposer);
  mediaInput.addEventListener('input', updateComposer);
  voiceButton.addEventListener('click', startVoice);
  refreshButton.addEventListener('click', () => load(true));

  root.querySelector('[data-smm-draft]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (!textarea.value.trim()) {
      toast('Сначала надиктуйте или напишите текст поста', 'error');
      textarea.focus();
      return;
    }
    button.disabled = true;
    try {
      const data = await api.post('/api/admin/smm/drafts', {
        text: textarea.value,
        mediaUrl: mediaInput.value,
      });
      if (!alive) return;
      state.posts.unshift(data.post);
      renderPosts();
      toast('Черновик сохранён', 'ok');
    } catch (error) {
      toast(error.message || 'Не удалось сохранить черновик', 'error');
    } finally {
      button.disabled = false;
    }
  });

  publishButton.addEventListener('click', async () => {
    const chosen = selectedConnections();
    if (!chosen.length || !textarea.value.trim()) {
      updateComposer();
      return;
    }
    publishButton.disabled = true;
    publishButton.innerHTML = `${icon('refresh')}Публикую…`;
    resultEl.innerHTML = '';
    try {
      const data = await api.post('/api/admin/smm/publish', {
        text: textarea.value,
        networks: chosen.map((item) => item.id),
        mediaUrl: mediaInput.value,
      });
      if (!alive) return;
      const post = data.post;
      state.posts.unshift(post);
      renderPosts();
      renderResult(post);
      if (post.status === 'published') {
        textarea.value = '';
        mediaInput.value = '';
        state.text = '';
        state.mediaUrl = '';
        rememberDraft('', '');
        toast('Пост опубликован', 'ok', 3400);
      } else {
        const failed = new Set(post.deliveries.filter((item) => item.status === 'failed').map((item) => item.network));
        state.selected = new Set([...state.selected].filter((id) => failed.has(id)));
        syncSelection();
        toast(post.status === 'partial' ? 'Пост опубликован не на всех площадках' : 'Не удалось опубликовать', 'error', 4200);
      }
      updateComposer();
    } catch (error) {
      if (!alive) return;
      toast(error.message || 'Не удалось опубликовать пост', 'error', 4200);
      resultEl.innerHTML = `<div class="smm-result smm-result--bad"><b>Публикация не отправлена</b><span>${esc(error.message || 'Проверьте подключение площадок.')}</span></div>`;
    } finally {
      if (alive) {
        publishButton.innerHTML = `${icon('send')}Опубликовать`;
        updateComposer();
      }
    }
  });

  activeSmmCleanup = () => {
    alive = false;
    stopVoice();
  };
  updateComposer();
  renderPosts();
  await load(false);
}

export function stopAdminSmm() {
  activeSmmCleanup?.();
  activeSmmCleanup = null;
}
