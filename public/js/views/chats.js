import { api } from '../api.js';
import { isPremium, store, emit } from '../store.js';
import { navigate } from '../router.js';
import {
  avatar,
  clock,
  dayLabel,
  el,
  esc,
  icon,
  timeAgo,
  toast,
} from '../ui.js';
import { openAuth } from './auth.js';
import { openPaywall } from './paywall.js';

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
    const preview = last
      ? `${last.mine ? '<b>Вы:</b> ' : ''}${esc(last.body)}`
      : '<span style="opacity:.6">Диалог начат</span>';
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
        <button class="icon-btn" type="button" data-action="back" aria-label="Назад">${icon('back')}</button>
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

  root.querySelector('[data-action="back"]').addEventListener('click', () => navigate('/chats'));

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
      if (initial) api.post(`/api/conversations/${conversationId}/read`, {}).catch(() => {});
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
          <p>${canMessage ? 'Напишите что-нибудь тёплое — это работает лучше «привет».' : 'Отправка сообщений открывается с подпиской PARAHUB+.'}</p>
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
        return `${separator}
          <div class="msg ${message.mine ? 'msg--mine' : ''}">
            <div class="msg__bubble">${esc(message.body)}</div>
            <div class="msg__time">${clock(message.createdAt)}</div>
          </div>`;
      })
      .join('');

    messagesHost.innerHTML = html;
    messagesHost.scrollTop = messagesHost.scrollHeight;
  }

  function paintComposer() {
    const mode = canMessage ? 'open' : 'locked';
    if (mode === composerMode) return;
    composerMode = mode;
    if (canMessage) {
      composerHost.className = 'composer';
      composerHost.innerHTML = `
        <input class="input" id="chat-input" type="text" maxlength="1000" placeholder="Сообщение…" autocomplete="off" />
        <button class="composer__send" type="button" data-action="send" aria-label="Отправить">${icon('send')}</button>`;
      const input = composerHost.querySelector('#chat-input');
      const send = composerHost.querySelector('[data-action="send"]');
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
        <div class="composer-lock">
          <span class="composer-lock__icon">${icon('lock')}</span>
          <span class="composer-lock__text"><b>Сообщения — в PARAHUB+</b>Читать можно бесплатно, отвечать — по подписке</span>
          <button class="pill pill--grad" type="button" data-action="paywall">Открыть</button>
        </div>`;
      composerHost.querySelector('[data-action="paywall"]').addEventListener('click', () =>
        openPaywall({ reason: 'messages', onSuccess: () => load() }),
      );
    }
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
    const node = el(`
      <div class="msg msg--mine">
        <div class="msg__bubble">${esc(message.body)}</div>
        <div class="msg__time">${clock(message.createdAt)}</div>
      </div>`);
    messagesHost.append(node);
    messagesHost.scrollTop = messagesHost.scrollHeight;
    lastId = message.id;
  }

  await load({ initial: true });
  const timer = setInterval(() => load(), 4000);
  return () => clearInterval(timer);
}
