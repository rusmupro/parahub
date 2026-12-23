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

function versionedMediaUrl(url, version) {
  const value = String(url || '');
  if (!value || !version || !value.startsWith('/media/smm/')) return value;
  return `${value}${value.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}`;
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
  review: 'Ждёт одобрения',
  approved: 'Одобрено',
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
  const agentMedia =
    post.source === 'agent' && post.mediaUrl
      ? `<div class="smm-post__media">${
          post.mediaKind === 'video'
            ? `<video src="${esc(versionedMediaUrl(post.mediaUrl, post.updatedAt))}" ${post.posterUrl ? `poster="${esc(versionedMediaUrl(post.posterUrl, post.updatedAt))}"` : ''} muted playsinline preload="metadata"></video>`
            : `<img src="${esc(versionedMediaUrl(post.mediaUrl, post.updatedAt))}" alt="Креатив SMM-агента" loading="lazy" />`
        }</div>`
      : '';
  return `
    <article class="smm-post smm-post--${esc(post.status)}">
      <header class="smm-post__top">
        <span class="smm-status smm-status--${esc(post.status)}">${esc(POST_STATUS[post.status] || post.status)}</span>
        <time>${esc(when(post.createdAt))}</time>
      </header>
      ${post.source === 'agent' ? `<span class="smm-post__agent">${icon('sparkles')} SMM-агент${post.audioUrl ? ` · ${icon('mic')} озвучено` : ''}</span>` : ''}
      <p class="smm-post__text">${esc(post.text)}</p>
      ${agentMedia}
      ${deliveries}
      ${errors}
      ${['draft', 'review', 'approved', 'partial', 'failed'].includes(post.status) ? `<button class="admin-btn admin-btn--small" type="button" data-smm-load="${esc(post.id)}">Открыть в редакторе</button>` : ''}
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
    agent: null,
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
      <p class="admin-lead">Надиктуйте идею агенту или напишите готовый текст сами, выберите площадки и опубликуйте. Агент работает локально: без внешних API и ключей. Голосовой ввод работает в Chrome и Edge — включите микрофон по запросу браузера.</p>
      <div class="smm-networks" data-smm-networks></div>
      <div class="smm-agent" data-smm-agent>
        <div class="smm-agent__head">
          <div>
            <p class="admin-kicker">идея → текст → картинка или видео → одобрение</p>
            <h3>${icon('sparkles')}SMM-агент PARAHUB</h3>
          </div>
          <span class="smm-agent__badge">локально · бесплатно</span>
        </div>
        <p class="smm-agent__lead">Расскажите, какой пост нужен. Агент соберёт текст, озвучит его естественным русским нейроголосом Silero, нарисует брендированную картинку или смонтирует вертикальный ролик из реальных видео с эффектами и субтитрами. Ничего не опубликуется, пока вы не нажмёте «Одобрить».</p>
        <label class="smm-agent__label" for="smm-agent-brief">Что сделать?</label>
        <textarea id="smm-agent-brief" class="smm-agent__brief" data-agent-brief maxlength="1200" rows="3" placeholder="Например: напиши пост-анонс, что просмотр видеоанкет теперь бесплатный для всех. Сделай бодро и добавь призыв перейти на сайт."></textarea>
        <div class="smm-agent__briefbar">
          <button class="smm-voice smm-voice--small" type="button" data-agent-voice ${SpeechRecognition ? '' : 'disabled'}>
            ${icon('mic')}<span data-agent-voice-label>Сказать голосом</span>
          </button>
          <span class="smm-voice-status" data-agent-voice-status>${SpeechRecognition ? 'Нажмите и опишите идею' : 'Голосовой ввод не поддерживается'}</span>
        </div>
        <div class="smm-agent__controls">
          <fieldset class="smm-agent__format">
            <legend>Формат креатива</legend>
            <label><input type="radio" name="smm-agent-format" value="image" checked /><span>Изображение</span></label>
            <label><input type="radio" name="smm-agent-format" value="video" /><span>Видео · 7 сек</span></label>
          </fieldset>
          <button class="admin-btn smm-agent__generate" type="button" data-agent-generate>${icon('sparkles')}Собрать пост</button>
        </div>
        <p class="smm-agent__status" data-agent-status>Опишите идею словами или голосом.</p>
      </div>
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
          <div class="smm-agent-review" data-smm-agent-review hidden>
            <div class="smm-agent-review__media" data-smm-agent-media></div>
            <div class="smm-agent-review__body">
              <span class="smm-agent-review__eyebrow">Креатив агента</span>
              <strong data-smm-agent-review-status></strong>
              <p data-smm-agent-review-note>Текст можно исправить выше. После одобрения нажмите «Опубликовать» — без этого публикация заблокирована.</p>
              <div class="smm-agent-review__actions">
                <button class="admin-btn admin-btn--small" type="button" data-smm-agent-approve>${icon('check')}Одобрить</button>
                <button class="admin-btn admin-btn--small admin-btn--ghost" type="button" data-smm-agent-reset>Сбросить</button>
              </div>
            </div>
          </div>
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
  const briefInput = root.querySelector('[data-agent-brief]');
  const agentVoiceButton = root.querySelector('[data-agent-voice]');
  const agentVoiceLabel = root.querySelector('[data-agent-voice-label]');
  const agentVoiceStatus = root.querySelector('[data-agent-voice-status]');
  const agentGenerateButton = root.querySelector('[data-agent-generate]');
  const agentStatusEl = root.querySelector('[data-agent-status]');
  const agentReviewEl = root.querySelector('[data-smm-agent-review]');
  const agentMediaEl = root.querySelector('[data-smm-agent-media]');
  const agentReviewStatus = root.querySelector('[data-smm-agent-review-status]');
  const agentReviewNote = root.querySelector('[data-smm-agent-review-note]');
  const agentApproveButton = root.querySelector('[data-smm-agent-approve]');
  const agentResetButton = root.querySelector('[data-smm-agent-reset]');

  function selectedConnections() {
    return state.connections.filter((item) => state.selected.has(item.id) && item.ready);
  }

  function updateComposer() {
    state.text = textarea.value;
    state.mediaUrl = mediaInput.value.trim();
    if (state.agent?.postId) {
      // Generated drafts must not turn into ordinary localStorage drafts: on
      // reload they are reopened only from the server with their approval state.
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* localStorage may be unavailable */
      }
    } else {
      rememberDraft(state.text, state.mediaUrl);
    }
    const chosen = selectedConnections();
    const agentMedia = state.agent?.postId ? state.agent : null;
    const limit = agentMedia ? 1024 : chosen.length ? Math.min(...chosen.map((item) => item.maxText)) : 4096;
    counter.textContent = `${state.text.length} / ${limit}`;
    counter.classList.toggle('is-over', state.text.length > limit);
    previewEl.textContent = state.text.trim() || 'Здесь появится текст будущего поста.';
    previewEl.classList.toggle('is-empty', !state.text.trim());
    const over = state.text.length > limit;
    const needsApproval = Boolean(agentMedia) && !state.agent.approved;
    const unsupported = agentMedia?.mediaKind
      ? chosen.find((item) => !Array.isArray(item.media) || !item.media.includes(agentMedia.mediaKind))
      : null;
    const noVoice = agentMedia?.audioUrl ? chosen.find((item) => !item.audio) : null;
    publishButton.disabled = !chosen.length || !state.text.trim() || over || needsApproval || Boolean(unsupported) || Boolean(noVoice);
    noteEl.textContent = !state.connections.some((item) => item.ready)
      ? 'Пока нет готовых площадок. Добавьте бота в администраторы канала или подключите API.'
      : !chosen.length
        ? 'Выберите хотя бы одну готовую площадку.'
        : needsApproval
          ? 'Сначала прочитайте текст и превью, затем нажмите «Одобрить».'
          : unsupported
            ? `${unsupported.label} не принимает ${agentMedia.mediaKind === 'video' ? 'видео' : 'изображения'} из локального агента. Снимите эту площадку или выберите другой формат.`
          : noVoice
            ? `${noVoice.label} не поддерживает русскую озвучку агента. Оставьте Telegram или создайте публикацию без озвучки.`
        : over
          ? agentMedia
            ? 'Для креатива с подписью максимум 1024 символа — сократите текст.'
            : `Текст длиннее лимита ${chosen.find((item) => item.maxText === limit)?.label || ''} — сократите его.`
          : `${agentMedia ? 'Одобрено. ' : ''}Будет опубликовано: ${chosen.map((item) => item.label).join(', ')}.`;
  }

  function renderAgentReview() {
    const agent = state.agent;
    if (!agent?.postId) {
      agentReviewEl.hidden = true;
      agentMediaEl.innerHTML = '';
      delete agentMediaEl.dataset.key;
      return;
    }
    agentReviewEl.hidden = false;
    const mediaKey = `${agent.postId}:${agent.mediaUrl}:${agent.version || ''}:${agent.audioUrl || ''}`;
    if (agentMediaEl.dataset.key !== mediaKey) {
      agentMediaEl.dataset.key = mediaKey;
      const videoSrc = versionedMediaUrl(agent.mediaUrl, agent.version);
      const posterSrc = versionedMediaUrl(agent.posterUrl, agent.version);
      if (agent.mediaKind === 'video') {
        const voiceNote = agent.audioUrl
          ? `<div class="smm-agent-review__voice-note">${icon('volume')}Голос встроен в видео</div>`
          : '';
        agentMediaEl.innerHTML = `<video data-smm-agent-player controls playsinline preload="metadata" src="${esc(videoSrc)}" ${posterSrc ? `poster="${esc(posterSrc)}"` : ''}></video>${voiceNote}`;
      } else {
        const audio = agent.audioUrl
          ? `<div class="smm-agent-review__audio"><span>${icon('volume')}Русская озвучка</span><audio controls preload="metadata" src="${esc(versionedMediaUrl(agent.audioUrl, agent.version))}"></audio></div>`
          : '';
        agentMediaEl.innerHTML = `<img src="${esc(videoSrc)}" alt="Креатив, созданный SMM-агентом PARAHUB" />${audio}`;
      }
    }
    agentReviewEl.classList.toggle('is-approved', Boolean(agent.approved));
    const retry = ['partial', 'failed'].includes(agent.attempted);
    agentReviewStatus.textContent = agent.approved
      ? retry
        ? 'Одобрено, но не все площадки приняли публикацию'
        : 'Одобрено — можно публиковать'
      : 'Ждёт вашего одобрения';
    const narrationNote = agent.audioUrl
      ? ' Озвучка готова.'
      : agent.audioError
        ? ` Озвучка не создана: ${agent.audioError}.`
        : '';
    agentReviewNote.textContent = agent.approved
      ? retry
        ? 'Текст можно исправить и одобрить заново. Для повтора отправьте пост в площадки с ошибкой.'
        : `Текст можно исправить выше. Если измените его, агент заново создаст креатив и озвучку, а одобрить понадобится снова.${narrationNote}`
      : `Проверьте текст, креатив и звук. После одобрения станет доступна кнопка «Опубликовать».${narrationNote}`;
    agentApproveButton.disabled = Boolean(agent.approved);
    agentApproveButton.innerHTML = `${icon(agent.approved ? 'check' : 'sparkles')}${agent.approved ? 'Одобрено' : 'Одобрить'}`;
  }

  function loadAgentPost(post) {
    if (!post || post.source !== 'agent') return false;
    state.agent = {
      postId: post.id,
      approved: ['approved', 'partial', 'failed'].includes(post.status),
      attempted: ['partial', 'failed'].includes(post.status) ? post.status : '',
      mediaKind: post.mediaKind || '',
      mediaUrl: post.mediaUrl || '',
      posterUrl: post.posterUrl || '',
      audioUrl: post.audioUrl || '',
      audioDurationMs: Number(post.audioDurationMs) || 0,
      audioError: post.audioError || '',
      version: post.updatedAt || post.approvedAt || Date.now(),
      status: post.status,
      sourceText: post.text || '',
    };
    textarea.value = post.text || '';
    state.text = textarea.value;
    mediaInput.value = '';
    state.mediaUrl = '';
    renderAgentReview();
    updateComposer();
    return true;
  }

  function leaveAgentPost(clearEditor = true) {
    state.agent = null;
    if (clearEditor) {
      textarea.value = '';
      mediaInput.value = '';
      state.text = '';
      state.mediaUrl = '';
    }
    renderAgentReview();
    updateComposer();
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
        if (post.source === 'agent') {
          loadAgentPost(post);
          toast(post.approvedAt ? 'Пост агента открыт в редакторе' : 'Пост агента ждёт вашего одобрения');
          root.querySelector('.smm-writer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        state.agent = null;
        renderAgentReview();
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

  function upsertPost(post) {
    const index = state.posts.findIndex((item) => item.id === post.id);
    if (index >= 0) state.posts[index] = post;
    else state.posts.unshift(post);
  }

  let voiceTarget = 'post';
  function voiceControls(target) {
    if (target === 'brief') {
      return {
        input: briefInput,
        button: agentVoiceButton,
        label: agentVoiceLabel,
        status: agentVoiceStatus,
        idleLabel: 'Сказать голосом',
        idleStatus: 'Нажмите и опишите идею',
      };
    }
    return {
      input: textarea,
      button: voiceButton,
      label: voiceLabel,
      status: voiceStatus,
      idleLabel: 'Начать голосовой ввод',
      idleStatus: 'Нажмите и говорите',
    };
  }

  function resetVoiceButton(target) {
    const controls = voiceControls(target);
    controls.button.classList.remove('is-listening');
    controls.button.setAttribute('aria-pressed', 'false');
    controls.label.textContent = controls.idleLabel;
    controls.status.textContent = controls.idleStatus;
  }

  function stopVoice() {
    listening = false;
    const current = recognition;
    recognition = null;
    if (current) {
      current.onresult = null;
      current.onerror = null;
      current.onend = null;
      try {
        current.stop();
      } catch {
        /* already stopped */
      }
    }
    resetVoiceButton('post');
    resetVoiceButton('brief');
  }

  function startVoice(target = 'post') {
    if (!SpeechRecognition) {
      toast('Голосовой ввод доступен в Chrome и Edge', 'error', 3600);
      return;
    }
    if (listening) {
      const same = voiceTarget === target;
      stopVoice();
      if (same) return;
    }
    const controls = voiceControls(target);
    try {
      const rec = new SpeechRecognition();
      recognition = rec;
      voiceTarget = target;
      rec.lang = 'ru-RU';
      rec.continuous = true;
      rec.interimResults = true;
      voiceBase = controls.input.value.trim();
      listening = true;
      let hadError = false;
      controls.button.classList.add('is-listening');
      controls.button.setAttribute('aria-pressed', 'true');
      controls.label.textContent = 'Остановить запись';
      controls.status.textContent = target === 'brief' ? 'Слушаю… опишите идею' : 'Слушаю… говорите';
      rec.onresult = (event) => {
        let interim = '';
        let finalPart = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const phrase = event.results[index][0].transcript;
          if (event.results[index].isFinal) finalPart += phrase.trim() + ' ';
          else interim += phrase;
        }
        if (finalPart.trim()) voiceBase = [voiceBase.trim(), finalPart.trim()].filter(Boolean).join(' ');
        controls.input.value = [voiceBase.trim(), interim.trim()].filter(Boolean).join(' ');
        if (target === 'post') updateComposer();
        controls.status.textContent = interim ? 'Слушаю…' : 'Записываю…';
      };
      rec.onerror = (event) => {
        const code = event.error || '';
        const message =
          code === 'not-allowed' || code === 'service-not-allowed'
            ? 'Нет доступа к микрофону — разрешите его в браузере'
            : code === 'no-speech'
              ? 'Речь не распознана — попробуйте ещё раз'
              : code === 'network'
                ? 'Распознавание речи недоступно — проверьте сеть'
                : 'Не удалось распознать речь';
        hadError = true;
        controls.status.textContent = message;
        toast(message, 'error', 3600);
      };
      rec.onend = () => {
        if (recognition !== rec) return;
        const wasListening = listening;
        listening = false;
        recognition = null;
        controls.button.classList.remove('is-listening');
        controls.button.setAttribute('aria-pressed', 'false');
        controls.label.textContent = controls.idleLabel;
        if (wasListening && !hadError) controls.status.textContent = controls.idleStatus;
      };
      rec.start();
    } catch {
      listening = false;
      recognition = null;
      resetVoiceButton(target);
      controls.status.textContent = 'Не удалось запустить распознавание';
    }
  }

  textarea.addEventListener('input', () => {
    if (state.agent?.postId && state.agent.approved) {
      state.agent.approved = false;
      state.agent.attempted = '';
      renderAgentReview();
    }
    updateComposer();
  });
  mediaInput.addEventListener('input', updateComposer);
  voiceButton.addEventListener('click', () => startVoice('post'));
  agentVoiceButton.addEventListener('click', () => startVoice('brief'));
  refreshButton.addEventListener('click', () => load(true));

  agentGenerateButton.addEventListener('click', async () => {
    const brief = briefInput.value.trim();
    if (brief.length < 3) {
      toast('Опишите идею поста хотя бы в двух словах', 'error');
      briefInput.focus();
      return;
    }
    const format = root.querySelector('input[name="smm-agent-format"]:checked')?.value === 'video' ? 'video' : 'image';
    agentGenerateButton.disabled = true;
    agentGenerateButton.innerHTML = `${icon('refresh')}${format === 'video' ? 'Собираю и озвучиваю…' : 'Рисую и озвучиваю…'}`;
    agentStatusEl.textContent =
      format === 'video'
        ? 'Собираю текст, синтезирую русский нейроголос Silero, подбираю видео и монтирую ролик с эффектами и субтитрами. Это может занять около минуты.'
        : 'Собираю текст, записываю русскую нейроозвучку и рисую брендированную картинку…';
    try {
      const data = await api.post('/api/admin/smm/agent/generate', { brief, format });
      if (!alive) return;
      const post = data.post;
      upsertPost(post);
      stopVoice();
      mediaInput.value = '';
      state.mediaUrl = '';
      loadAgentPost(post);
      const compatible = state.connections.filter(
        (item) => item.ready && (item.media || []).includes(post.mediaKind) && (!post.audioUrl || item.audio),
      );
      const compatibleIds = new Set(compatible.map((item) => item.id));
      state.selected = new Set([...state.selected].filter((id) => compatibleIds.has(id)));
      if (!state.selected.size) state.selected = new Set(compatibleIds);
      syncSelection();
      renderPosts();
      const voiceMessage = post.audioUrl
        ? ' Русский нейроголос готов и добавлен.'
        : post.audioError
          ? ` Озвучка не создана: ${post.audioError}.`
          : '';
      agentStatusEl.textContent =
        format === 'video'
          ? `Видео готово.${voiceMessage} Включите звук в плеере, проверьте превью и текст, затем нажмите «Одобрить».`
          : `Изображение и аудиопревью готовы.${voiceMessage} Проверьте текст и звук, затем нажмите «Одобрить».`;
      toast(post.audioUrl ? 'Черновик и русская озвучка готовы — проверьте и одобрите' : 'Черновик агента готов — проверьте и одобрите', 'ok', 3600);
      root.querySelector('.smm-writer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      if (!alive) return;
      agentStatusEl.textContent = `Не получилось: ${error.message || 'ошибка генерации'}`;
      toast(error.message || 'Агент не смог собрать пост', 'error', 4200);
    } finally {
      if (alive) {
        agentGenerateButton.disabled = false;
        agentGenerateButton.innerHTML = `${icon('sparkles')}Собрать пост`;
      }
    }
  });

  agentApproveButton.addEventListener('click', async () => {
    if (!state.agent?.postId) return;
    if (!textarea.value.trim()) {
      toast('Текст поста пуст — добавьте текст перед одобрением', 'error');
      textarea.focus();
      return;
    }
    agentApproveButton.disabled = true;
    const textChanged = textarea.value.trim() !== (state.agent.sourceText || '');
    agentApproveButton.innerHTML = `${icon('refresh')}${textChanged ? 'Одобряю и обновляю…' : 'Одобряю…'}`;
    if (textChanged) {
      agentStatusEl.textContent = 'Текст изменён: пересоздаю озвучку и креатив, затем одобрю. Подождите…';
    }
    try {
      const data = await api.post('/api/admin/smm/agent/approve', {
        id: state.agent.postId,
        text: textarea.value,
      });
      if (!alive) return;
      upsertPost(data.post);
      state.agent.approved = true;
      state.agent.attempted = '';
      state.agent.status = 'approved';
      state.agent.audioUrl = data.post.audioUrl || '';
      state.agent.audioDurationMs = Number(data.post.audioDurationMs) || 0;
      state.agent.audioError = data.post.audioError || '';
      state.agent.version = data.post.updatedAt || Date.now();
      state.agent.sourceText = data.post.text || textarea.value;
      agentStatusEl.textContent = textChanged
        ? 'Текст изменён: озвучка и креатив пересозданы. Пост одобрен — выберите площадки и публикуйте.'
        : 'Одобрено. Выберите площадки и нажмите «Опубликовать» — только сейчас публикация станет доступна.';
      renderAgentReview();
      renderPosts();
      updateComposer();
      toast('Одобрено — теперь можно публиковать', 'ok', 3000);
    } catch (error) {
      if (!alive) return;
      toast(error.message || 'Не удалось одобрить пост', 'error', 4200);
      renderAgentReview();
    }
  });

  agentResetButton.addEventListener('click', () => {
    if (!state.agent?.postId) return;
    stopVoice();
    leaveAgentPost(true);
    agentStatusEl.textContent = 'Редактор очищен. Опишите новую идею или напишите текст вручную.';
  });

  root.querySelector('[data-smm-draft]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (state.agent?.postId) {
      toast('Этот пост уже сохранён агентом — проверьте его и нажмите «Одобрить»');
      return;
    }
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
    if (!chosen.length || !textarea.value.trim() || (state.agent?.postId && !state.agent.approved)) {
      updateComposer();
      return;
    }
    const agentPostId = state.agent?.postId || '';
    const payload = {
      text: textarea.value,
      networks: chosen.map((item) => item.id),
      mediaUrl: agentPostId ? '' : mediaInput.value,
    };
    if (agentPostId) payload.postId = agentPostId;
    publishButton.disabled = true;
    publishButton.innerHTML = `${icon('refresh')}Публикую…`;
    resultEl.innerHTML = '';
    try {
      const data = await api.post('/api/admin/smm/publish', payload);
      if (!alive) return;
      const post = data.post;
      upsertPost(post);
      renderPosts();
      renderResult(post);
      if (post.status === 'published') {
        textarea.value = '';
        mediaInput.value = '';
        state.text = '';
        state.mediaUrl = '';
        state.agent = null;
        renderAgentReview();
        agentStatusEl.textContent = 'Готово — пост опубликован. Можно описать следующую идею.';
        rememberDraft('', '');
        toast('Пост опубликован', 'ok', 3400);
      } else {
        const failed = new Set(post.deliveries.filter((item) => item.status === 'failed').map((item) => item.network));
        state.selected = new Set([...state.selected].filter((id) => failed.has(id)));
        if (agentPostId && state.agent) {
          state.agent.approved = true;
          state.agent.attempted = post.status;
          renderAgentReview();
        }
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
