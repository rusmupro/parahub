import { api, uploadChatMedia } from '../api.js';
import { isPremium, store, emit } from '../store.js';
import { navigate } from '../router.js';
import {
  avatar,
  clock,
  dayLabel,
  el,
  esc,
  icon,
  openSheet,
  closeSheet,
  timeAgo,
  toast,
} from '../ui.js';
import { openAuth } from './auth.js';
import { openPaywall } from './paywall.js';

const CHAT_MEDIA_MAX_SECONDS = 60;

function mediaDuration(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function waveBars(seed = 1, count = 24) {
  const nums = String(seed)
    .split('')
    .reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7);
  return Array.from({ length: count }, (_, index) => {
    const height = Math.round(26 + ((Math.sin(index * 1.7 + nums * 0.17) + 1) / 2) * 62);
    return `<i style="height:${height}%;animation-delay:${(index % 7) * 0.06}s"></i>`;
  }).join('');
}

function messageHtml(message) {
  const mine = message.mine ? 'msg--mine' : '';
  if (message.kind === 'voice' && message.mediaUrl) {
    return `
      <div class="msg ${mine} msg--voice">
        <div class="msg__bubble msg__bubble--voice">
          <div class="voice-note">
            <button class="voice-note__play" type="button" aria-label="Воспроизвести голосовое сообщение">
              ${icon('play')}<span class="voice-note__pause" aria-hidden="true"></span>
            </button>
            <span class="voice-note__wave" aria-hidden="true">${waveBars(message.id, 22)}</span>
            <span class="voice-note__dur">${mediaDuration(message.durationMs)}</span>
            <audio preload="metadata" src="${esc(message.mediaUrl)}"></audio>
          </div>
        </div>
        <div class="msg__time">${clock(message.createdAt)}</div>
      </div>`;
  }
  if (message.kind === 'circle' && message.mediaUrl) {
    return `
      <div class="msg ${mine} msg--circle">
        <button class="circle-note" type="button" aria-label="Воспроизвести видео-кружок, ${mediaDuration(message.durationMs)}">
          <video src="${esc(message.mediaUrl)}" playsinline loop preload="metadata"></video>
          <span class="circle-note__play" aria-hidden="true">${icon('play')}</span>
          <span class="circle-note__dur">${mediaDuration(message.durationMs)}</span>
        </button>
        <div class="msg__time">${clock(message.createdAt)}</div>
      </div>`;
  }
  return `
    <div class="msg ${mine}">
      <div class="msg__bubble">${esc(message.body)}</div>
      <div class="msg__time">${clock(message.createdAt)}</div>
    </div>`;
}

function previewHtml(last) {
  if (!last) return '<span style="opacity:.6">Диалог начат</span>';
  if (last.kind === 'voice') {
    return `<span class="conv__kind">${icon('mic')} Голосовое${last.durationMs ? ` · ${mediaDuration(last.durationMs)}` : ''}</span>`;
  }
  if (last.kind === 'circle') {
    return `<span class="conv__kind">${icon('camera')} Видео-кружок${last.durationMs ? ` · ${mediaDuration(last.durationMs)}` : ''}</span>`;
  }
  return esc(last.body);
}

export async function renderChats(root) {
  root.innerHTML = `
    <section class="screen screen--chats">
      <header class="hdr">
        <h1>Сообщения</h1>
        <div class="hdr__spacer"></div>
        ${isPremium() ? `<span class="badge-plus">${icon('crown')}PARAHUB+</span>` : ''}
      </header>
      <div id="chats-body" style="flex:1;display:flex;flex-direction:column;min-height:0"></div>
    </section>
  `;

  const host = root.querySelector('#chats-body');

  if (!store.me) {
    host.innerHTML = `
      <div class="scroll">
        <div class="empty">
          <span class="empty__icon">${icon('lock')}</span>
          <h3>Сообщения по подписке</h3>
          <p>Войдите, чтобы увидеть переписку. Отправка сообщений открывается с PARAHUB+.</p>
          <button class="btn" data-action="login" style="max-width:240px;margin-top:8px">Войти или создать аккаунт</button>
        </div>
      </div>`;
    host.querySelector('[data-action="login"]').addEventListener('click', () => openAuth({}));
    return;
  }

  host.innerHTML = `
    ${isPremium() ? '' : `<div class="lock-banner">${icon('lock')}<span><b>Отвечать</b> можно с PARAHUB+</span><button class="link" data-action="paywall">Открыть</button></div>`}
    <div class="scroll" id="conv-scroll"></div>`;

  host.querySelector('[data-action="paywall"]')?.addEventListener('click', () => openPaywall({ reason: 'messages' }));

  const scroll = host.querySelector('#conv-scroll');

  async function load() {
    try {
      const data = await api.get('/api/conversations');
      store.conversations = data.items;
      store.unreadTotal = data.items.reduce((sum, item) => sum + item.unread, 0);
      emit('unread', store.unreadTotal);
      render(data.items);
    } catch (error) {
      scroll.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Не удалось загрузить</h3><p>${esc(error.message)}</p></div>`;
    }
  }

  function render(items) {
    if (!items.length) {
      scroll.innerHTML = `
        <div class="empty">
          <span class="empty__icon">${icon('message')}</span>
          <h3>Пока тихо</h3>
          <p>Найдите кого-то в ленте и напишите первым — или дождитесь взаимного лайка.</p>
          <button class="btn" data-action="feed" style="max-width:220px;margin-top:8px">Смотреть ленту</button>
        </div>`;
      scroll.querySelector('[data-action="feed"]').addEventListener('click', () => navigate('/feed'));
      return;
    }

    scroll.innerHTML = `<ul class="conv-list">${items.map(convHtml).join('')}</ul>`;
    scroll.querySelectorAll('.conv').forEach((button) => {
      button.addEventListener('click', () => navigate(`/chats/${button.dataset.id}`));
    });
  }

  function convHtml(item) {
    const partner = item.partner;
    const last = item.lastMessage;
    const preview = `${last?.mine ? '<b>Вы:</b> ' : ''}${previewHtml(last)}`;
    return `
      <li>
        <button class="conv" type="button" data-id="${esc(item.id)}">
          ${avatar(partner, { size: 46 })}
          <span class="conv__body">
            <span class="conv__top">
              <span class="conv__name">${esc(partner.name)}, ${esc(partner.age)}</span>
              <span class="conv__time">${last ? timeAgo(last.createdAt) : ''}</span>
            </span>
            <span class="conv__last">${preview}</span>
          </span>
          ${item.unread ? `<span class="conv__unread">${item.unread}</span>` : ''}
        </button>
      </li>`;
  }

  await load();
  const timer = setInterval(load, 12_000);
  return () => clearInterval(timer);
}

export async function renderChat(root, conversationId) {
  root.innerHTML = `
    <section class="screen screen--chat">
      <header class="chat-hdr">
        <div data-role="avatar"></div>
        <div>
          <div class="chat-hdr__name" data-role="name">Загрузка…</div>
          <div class="chat-hdr__meta" data-role="meta">диалог PARAHUB</div>
        </div>
        <div style="flex:1"></div>
        <button class="icon-btn" type="button" data-action="profile" aria-label="Профиль">${icon('user')}</button>
      </header>
      <div class="messages" id="messages"></div>
      <div data-role="composer"></div>
    </section>
  `;

  const messagesHost = root.querySelector('#messages');
  const composerHost = root.querySelector('[data-role="composer"]');
  let conversation = null;
  let partner = null;
  let lastId = null;
  let canMessage = false;
  let composerMode = null;

  async function load({ initial = false } = {}) {
    try {
      const data = await api.get(`/api/conversations/${conversationId}`);
      conversation = data.conversation;
      partner = conversation.partner;
      canMessage = Boolean(data.capabilities.canMessage);
      root.querySelector('[data-role="avatar"]').innerHTML = avatar(partner, { size: 38 });
      root.querySelector('[data-role="name"]').textContent = `${partner.name}, ${partner.age}`;
      root.querySelector('[data-role="meta"]').textContent = isPremium()
        ? 'PARAHUB+ · можно писать'
        : 'чтение · ответ по подписке';
      root.querySelector('[data-action="profile"]').onclick = () => navigate(`/u/${partner.id}`);

      const last = data.messages[data.messages.length - 1];
      if (last?.id !== lastId) {
        lastId = last?.id || null;
        paintMessages(data.messages);
      }
      paintComposer();
      if (initial) {
        // The composer is injected after the first message paint, so scroll
        // again once it has taken its height. Otherwise the latest bubble can
        // stay partly hidden behind the input bar.
        messagesHost.scrollTop = messagesHost.scrollHeight;
        requestAnimationFrame(() => {
          messagesHost.scrollTop = messagesHost.scrollHeight;
        });
        api.post(`/api/conversations/${conversationId}/read`, {}).catch(() => {});
      }
    } catch (error) {
      messagesHost.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Диалог недоступен</h3><p>${esc(error.message)}</p><button class="btn" data-action="to-chats" style="max-width:200px;margin-top:10px">К сообщениям</button></div>`;
      messagesHost.querySelector('[data-action="to-chats"]')?.addEventListener('click', () => navigate('/chats'));
    }
  }

  function paintMessages(messages) {
    if (!messages.length) {
      messagesHost.innerHTML = `
        <div class="empty empty--soft" style="margin:auto">
          <span class="empty__icon">${icon('message')}</span>
          <h3>Начните первым</h3>
          <p>${canMessage ? 'Напишите, запишите голосовое или видео-кружок — это работает лучше «привет».' : 'Отправка сообщений открывается с подпиской PARAHUB+.'}</p>
        </div>`;
      return;
    }

    let day = '';
    const html = messages
      .map((message) => {
        const label = dayLabel(message.createdAt);
        let separator = '';
        if (label !== day) {
          day = label;
          separator = `<div class="day-sep">${esc(label)}</div>`;
        }
        return `${separator}${messageHtml(message)}`;
      })
      .join('');

    messagesHost.innerHTML = html;
    bindMessageMedia();
    messagesHost.scrollTop = messagesHost.scrollHeight;
  }

  function bindMessageMedia(scope = messagesHost) {
    scope.querySelectorAll('.voice-note').forEach((note) => {
      if (note.dataset.bound === '1') return;
      note.dataset.bound = '1';
      const audio = note.querySelector('audio');
      const button = note.querySelector('.voice-note__play');
      button.addEventListener('click', () => {
        if (audio.paused) {
          messagesHost.querySelectorAll('audio, video').forEach((media) => {
            if (media !== audio) media.pause();
          });
          audio.play().catch(() => toast('Не удалось включить голосовое', 'error'));
        } else {
          audio.pause();
        }
      });
      audio.addEventListener('play', () => {
        note.classList.add('is-playing');
        button.setAttribute('aria-label', 'Пауза');
      });
      audio.addEventListener('pause', () => {
        note.classList.remove('is-playing');
        button.setAttribute('aria-label', 'Воспроизвести голосовое сообщение');
      });
    });

    scope.querySelectorAll('.circle-note').forEach((note) => {
      if (note.dataset.bound === '1') return;
      note.dataset.bound = '1';
      const video = note.querySelector('video');
      note.addEventListener('click', () => {
        if (video.paused) {
          messagesHost.querySelectorAll('audio, video').forEach((media) => {
            if (media !== video) media.pause();
          });
          video.muted = false;
          video.play().catch(() => {
            video.muted = true;
            video.play().catch(() => toast('Не удалось воспроизвести видео-кружок', 'error'));
          });
        } else {
          video.pause();
        }
      });
      video.addEventListener('play', () => {
        note.classList.add('is-playing');
        note.setAttribute('aria-label', 'Пауза');
      });
      video.addEventListener('pause', () => {
        note.classList.remove('is-playing');
        note.setAttribute('aria-label', `Воспроизвести видео-кружок, ${mediaDuration(messageDurationFromNode(note))}`);
      });
    });
  }

  function messageDurationFromNode(note) {
    const label = note.querySelector('.circle-note__dur')?.textContent || '';
    const [minutes, seconds] = label.split(':').map(Number);
    return Math.round(((minutes || 0) * 60 + (seconds || 0)) * 1000);
  }

  function paintComposer() {
    const mode = canMessage ? 'open' : 'locked';
    if (mode === composerMode) return;
    composerMode = mode;
    if (canMessage) {
      composerHost.className = 'composer';
      composerHost.innerHTML = `
        <button class="composer__tool composer__back" type="button" data-action="back" aria-label="Назад">${icon('back')}</button>
        <input class="input" id="chat-input" type="text" maxlength="1000" placeholder="Сообщение…" autocomplete="off" />
        <button class="composer__tool" type="button" data-action="voice" aria-label="Записать голосовое сообщение" title="Голосовое до 1 минуты">${icon('mic')}</button>
        <button class="composer__tool" type="button" data-action="circle" aria-label="Записать видео-кружок" title="Видео-кружок до 1 минуты">${icon('camera')}</button>
        <button class="composer__send" type="button" data-action="send" aria-label="Отправить">${icon('send')}</button>`;
      const input = composerHost.querySelector('#chat-input');
      const send = composerHost.querySelector('[data-action="send"]');
      composerHost.querySelector('[data-action="back"]').addEventListener('click', () => navigate('/chats'));
      composerHost.querySelector('[data-action="voice"]').addEventListener('click', () => openVoiceRecorder());
      composerHost.querySelector('[data-action="circle"]').addEventListener('click', () => openCircleRecorder());
      send.addEventListener('click', () => submit());
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          submit();
        }
      });
    } else {
      composerHost.className = 'composer composer--locked';
      composerHost.innerHTML = `
        <button class="composer__tool composer__back" type="button" data-action="back" aria-label="Назад">${icon('back')}</button>
        <div class="composer-lock">
          <span class="composer-lock__icon">${icon('lock')}</span>
          <span class="composer-lock__text"><b>Сообщения — в PARAHUB+</b>Читать можно бесплатно, отвечать — по подписке</span>
          <button class="pill pill--grad" type="button" data-action="paywall">Открыть</button>
        </div>`;
      composerHost.querySelector('[data-action="paywall"]').addEventListener('click', () =>
        openPaywall({ reason: 'messages', onSuccess: () => load() }),
      );
      composerHost.querySelector('[data-action="back"]').addEventListener('click', () => navigate('/chats'));
    }
  }

  function openVoiceRecorder() {
    if (!canMessage) return;
    const node = el(`
      <section class="sheet sheet--voice">
        <div class="sheet__handle"></div>
        <header class="sheet__head">
          <h2 class="sheet__title">${icon('mic')} Голосовое сообщение</h2>
          <p class="sheet__sub">До 1 минуты. Нажмите «Остановить», чтобы отправить.</p>
        </header>
        <div class="sheet__body">
          <div class="voice-rec is-connecting">
            <div class="voice-rec__orb">${icon('mic')}</div>
            <div class="voice-rec__timer" data-role="timer">0:00</div>
            <div class="voice-rec__bars" aria-hidden="true">${waveBars('voice-rec', 28)}</div>
            <p class="msg-rec__hint" data-role="hint">Готовим микрофон…</p>
          </div>
          <div class="msg-rec__actions">
            <button class="btn btn--ghost" type="button" data-action="voice-cancel">Отмена</button>
            <button class="btn" type="button" data-action="voice-primary" disabled>Остановить и отправить</button>
          </div>
        </div>
      </section>`);

    const voiceRec = node.querySelector('.voice-rec');
    const timerLabel = node.querySelector('[data-role="timer"]');
    const hint = node.querySelector('[data-role="hint"]');
    const primary = node.querySelector('[data-action="voice-primary"]');
    const cancel = node.querySelector('[data-action="voice-cancel"]');
    let stream = null;
    let recorder = null;
    let chunks = [];
    let startedAt = 0;
    let tickTimer = 0;
    let cancelled = false;
    let stopped = false;
    let elapsed = 0;
    let pendingBlob = null;

    function cleanup() {
      cancelled = true;
      clearInterval(tickTimer);
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }

    function stopRecorder() {
      if (stopped || !recorder || recorder.state === 'inactive') return;
      stopped = true;
      elapsed = Math.min(CHAT_MEDIA_MAX_SECONDS, Math.max(0.1, (Date.now() - startedAt) / 1000));
      clearInterval(tickTimer);
      timerLabel.textContent = mediaDuration(elapsed * 1000);
      voiceRec.classList.remove('is-recording');
      primary.disabled = true;
      primary.textContent = 'Отправляем…';
      hint.textContent = 'Отправляем голосовое…';
      try {
        recorder.stop();
      } catch {
        /* the recorder can already be stopping */
      }
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }

    async function sendPending() {
      if (!pendingBlob || cancelled) return;
      primary.disabled = true;
      primary.textContent = 'Отправляем…';
      hint.textContent = 'Отправляем голосовое…';
      try {
        const result = await uploadChatMedia(conversationId, pendingBlob, {
          kind: 'voice',
          durationSec: elapsed,
        });
        if (cancelled) return;
        closeSheet();
        appendOwn(result.message);
      } catch (error) {
        if (cancelled) return;
        if (error.isSubscription) {
          closeSheet();
          setTimeout(() => openPaywall({ reason: 'messages', onSuccess: () => load() }), 260);
          return;
        }
        hint.textContent = error.message || 'Не удалось отправить голосовое.';
        primary.disabled = false;
        primary.textContent = 'Повторить отправку';
      }
    }

    openSheet(node, { onClose: cleanup });
    cancel.addEventListener('click', () => closeSheet());
    primary.addEventListener('click', () => {
      if (pendingBlob) sendPending();
      else stopRecorder();
    });

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
          throw new Error('unsupported');
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
        const mime = candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
        recorder = mime
          ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64_000 })
          : new MediaRecorder(stream);
        recorder.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        recorder.onerror = () => {
          hint.textContent = 'Запись прервалась. Попробуйте ещё раз.';
        };
        recorder.onstop = async () => {
          if (cancelled) return;
          clearInterval(tickTimer);
          const type = (recorder.mimeType || mime || 'audio/webm').split(';')[0] || 'audio/webm';
          pendingBlob = new Blob(chunks, { type });
          if (!pendingBlob.size) {
            hint.textContent = 'Запись получилась пустой — попробуйте снова.';
            primary.disabled = false;
            primary.textContent = 'Повторить';
            return;
          }
          await sendPending();
        };
        chunks = [];
        startedAt = Date.now();
        recorder.start(250);
        voiceRec.classList.remove('is-connecting');
        voiceRec.classList.add('is-recording');
        timerLabel.textContent = '0:00';
        hint.textContent = 'Идёт запись… Нажмите «Остановить», когда закончите.';
        primary.disabled = false;
        primary.textContent = 'Остановить и отправить';
        tickTimer = setInterval(() => {
          const seconds = Math.min(CHAT_MEDIA_MAX_SECONDS, (Date.now() - startedAt) / 1000);
          timerLabel.textContent = mediaDuration(seconds * 1000);
          if (seconds >= CHAT_MEDIA_MAX_SECONDS) stopRecorder();
        }, 200);
      } catch (error) {
        voiceRec.classList.remove('is-connecting', 'is-recording');
        hint.textContent =
          error?.name === 'NotAllowedError'
            ? 'Микрофон недоступен. Разрешите доступ в браузере.'
            : 'Не удалось открыть микрофон. Попробуйте ещё раз.';
        primary.textContent = 'Недоступно';
        cancel.textContent = 'Закрыть';
      }
    })();
  }

  function openCircleRecorder() {
    if (!canMessage) return;
    const node = el(`
      <section class="sheet sheet--circle-rec">
        <div class="sheet__handle"></div>
        <header class="sheet__head">
          <h2 class="sheet__title">${icon('camera')} Видео-кружок</h2>
          <p class="sheet__sub">До 1 минуты. Смотрите в камеру — кружок уйдёт собеседнику.</p>
        </header>
        <div class="sheet__body">
          <div class="circle-rec is-connecting">
            <div class="circle-rec__frame">
              <video class="circle-rec__preview" autoplay muted playsinline></video>
              <span class="circle-rec__rec" aria-hidden="true"><i></i> запись</span>
              <span class="circle-rec__timer" data-role="timer">0:00</span>
            </div>
            <p class="msg-rec__hint" data-role="hint">Готовим камеру…</p>
          </div>
          <div class="msg-rec__actions">
            <button class="icon-btn msg-rec__flip" type="button" data-action="circle-flip" aria-label="Переключить камеру" title="Переключить камеру" disabled>${icon('refresh')}</button>
            <button class="btn btn--ghost" type="button" data-action="circle-cancel">Отмена</button>
            <button class="btn" type="button" data-action="circle-primary" disabled>Готовим камеру…</button>
          </div>
        </div>
      </section>`);

    const circleRec = node.querySelector('.circle-rec');
    const previewEl = node.querySelector('.circle-rec__preview');
    const timerLabel = node.querySelector('[data-role="timer"]');
    const hint = node.querySelector('[data-role="hint"]');
    const primary = node.querySelector('[data-action="circle-primary"]');
    const cancel = node.querySelector('[data-action="circle-cancel"]');
    const flipBtn = node.querySelector('[data-action="circle-flip"]');
    let stream = null;
    let recorder = null;
    let chunks = [];
    let startedAt = 0;
    let tickTimer = 0;
    let cancelled = false;
    let stopped = false;
    let elapsed = 0;
    let pendingBlob = null;
    let recording = false;
    let facing = 'user';
    let switching = false;

    function cameraConstraints(mode) {
      return {
        video: { facingMode: { ideal: mode }, width: { ideal: 480 }, height: { ideal: 480 } },
        audio: true,
      };
    }

    function updateFlipLabel() {
      const label = facing === 'environment' ? 'Включить фронтальную камеру' : 'Включить заднюю камеру';
      flipBtn.setAttribute('aria-label', label);
      flipBtn.title = label;
      previewEl.classList.toggle('is-mirrored', facing === 'user');
    }

    async function openCamera(mode) {
      const nextStream = await navigator.mediaDevices.getUserMedia(cameraConstraints(mode));
      if (cancelled) {
        nextStream.getTracks().forEach((track) => track.stop());
        return;
      }
      const actual = nextStream.getVideoTracks()[0]?.getSettings?.().facingMode;
      const track = nextStream.getVideoTracks()[0];
      const zoom = track?.getCapabilities?.().zoom;
      if (zoom && Number.isFinite(zoom.min) && zoom.min !== 1) {
        track.applyConstraints({ advanced: [{ zoom: zoom.min }] }).catch(() => {});
      }
      facing = actual === 'environment' || actual === 'user' ? actual : mode;
      stream = nextStream;
      previewEl.srcObject = stream;
      updateFlipLabel();
      await previewEl.play().catch(() => {});
    }

    async function switchCircleCamera() {
      if (switching || !stream || recording) return;
      switching = true;
      flipBtn.disabled = true;
      primary.disabled = true;
      const previousFacing = facing;
      const nextFacing = previousFacing === 'user' ? 'environment' : 'user';
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      try {
        await openCamera(nextFacing);
        circleRec.classList.remove('is-connecting');
        hint.textContent =
          facing === previousFacing
            ? 'Другая камера на этом устройстве не найдена.'
            : facing === 'environment'
              ? 'Задняя камера включена.'
              : 'Фронтальная камера включена.';
      } catch {
        try {
          await openCamera(previousFacing);
          hint.textContent = 'Не удалось переключить камеру. Вернули прежнюю.';
        } catch {
          hint.textContent = 'Не удалось открыть камеру. Попробуйте ещё раз.';
        }
      } finally {
        switching = false;
        flipBtn.disabled = !stream || recording;
        primary.disabled = !stream || recording;
        if (stream && !recording) primary.textContent = 'Начать запись';
      }
    }

    function cleanup() {
      cancelled = true;
      clearInterval(tickTimer);
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      previewEl.srcObject = null;
    }

    function stopRecorder() {
      if (stopped || !recorder || recorder.state === 'inactive') return;
      stopped = true;
      recording = false;
      flipBtn.disabled = true;
      elapsed = Math.min(CHAT_MEDIA_MAX_SECONDS, Math.max(0.1, (Date.now() - startedAt) / 1000));
      clearInterval(tickTimer);
      timerLabel.textContent = mediaDuration(elapsed * 1000);
      circleRec.classList.remove('is-recording');
      primary.disabled = true;
      primary.textContent = 'Отправляем…';
      hint.textContent = 'Отправляем видео-кружок…';
      try {
        recorder.stop();
      } catch {
        /* the recorder can already be stopping */
      }
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }

    async function sendPending() {
      if (!pendingBlob || cancelled) return;
      primary.disabled = true;
      primary.textContent = 'Отправляем…';
      hint.textContent = 'Отправляем видео-кружок…';
      try {
        const result = await uploadChatMedia(conversationId, pendingBlob, {
          kind: 'circle',
          durationSec: elapsed,
        });
        if (cancelled) return;
        closeSheet();
        appendOwn(result.message);
      } catch (error) {
        if (cancelled) return;
        if (error.isSubscription) {
          closeSheet();
          setTimeout(() => openPaywall({ reason: 'messages', onSuccess: () => load() }), 260);
          return;
        }
        hint.textContent = error.message || 'Не удалось отправить видео-кружок.';
        primary.disabled = false;
        primary.textContent = 'Повторить отправку';
      }
    }

    function startRecording() {
      if (!stream) return;
      try {
        const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
        const mime = candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
        recorder = mime
          ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 64_000 })
          : new MediaRecorder(stream);
      } catch {
        hint.textContent = 'Браузер не поддерживает запись видео-кружка.';
        return;
      }
      chunks = [];
      stopped = false;
      startedAt = Date.now();
      recording = true;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        hint.textContent = 'Запись прервалась. Попробуйте ещё раз.';
      };
      recorder.onstop = async () => {
        if (cancelled) return;
        clearInterval(tickTimer);
        const type = (recorder.mimeType || mime || 'video/webm').split(';')[0] || 'video/webm';
        pendingBlob = new Blob(chunks, { type });
        if (!pendingBlob.size) {
          hint.textContent = 'Запись получилась пустой — попробуйте снова.';
          primary.disabled = false;
          primary.textContent = 'Повторить';
          return;
        }
        await sendPending();
      };
      recorder.start(250);
      circleRec.classList.remove('is-connecting');
      circleRec.classList.add('is-recording');
      flipBtn.disabled = true;
      timerLabel.textContent = '0:00';
      hint.textContent = 'Идёт запись… Нажмите «Остановить», когда закончите.';
      primary.disabled = false;
      primary.textContent = 'Остановить и отправить';
      tickTimer = setInterval(() => {
        const seconds = Math.min(CHAT_MEDIA_MAX_SECONDS, (Date.now() - startedAt) / 1000);
        timerLabel.textContent = mediaDuration(seconds * 1000);
        if (seconds >= CHAT_MEDIA_MAX_SECONDS) stopRecorder();
      }, 200);
    }

    openSheet(node, { onClose: cleanup });
    cancel.addEventListener('click', () => closeSheet());
    flipBtn.addEventListener('click', switchCircleCamera);
    primary.addEventListener('click', () => {
      if (pendingBlob) sendPending();
      else if (recording) stopRecorder();
      else startRecording();
    });

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
          throw new Error('unsupported');
        }
        await openCamera('user');
        if (cancelled) return;
        circleRec.classList.remove('is-connecting');
        hint.textContent = 'Нажмите «Начать запись».';
        flipBtn.disabled = false;
        primary.disabled = false;
        primary.textContent = 'Начать запись';
      } catch (error) {
        circleRec.classList.remove('is-connecting');
        hint.textContent =
          error?.name === 'NotAllowedError'
            ? 'Камера недоступна. Разрешите доступ в браузере.'
            : 'Не удалось открыть камеру. Попробуйте ещё раз.';
        primary.textContent = 'Недоступно';
        cancel.textContent = 'Закрыть';
      }
    })();
  }

  async function submit() {
    const input = composerHost.querySelector('#chat-input');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    const send = composerHost.querySelector('[data-action="send"]');
    send.disabled = true;
    try {
      const result = await api.post(`/api/conversations/${conversationId}/messages`, { text });
      input.value = '';
      appendOwn(result.message);
    } catch (error) {
      if (error.isSubscription) {
        openPaywall({ reason: 'messages', onSuccess: () => load() });
      } else {
        toast(error.message || 'Сообщение не отправлено', 'error');
      }
    } finally {
      send.disabled = false;
      input.focus();
    }
  }

  function appendOwn(message) {
    const empty = messagesHost.querySelector('.empty');
    if (empty) messagesHost.innerHTML = '';
    const node = el(messageHtml(message));
    messagesHost.append(node);
    bindMessageMedia(node);
    messagesHost.scrollTop = messagesHost.scrollHeight;
    lastId = message.id;
  }

  await load({ initial: true });
  const timer = setInterval(() => load(), 4000);
  return () => clearInterval(timer);
}
