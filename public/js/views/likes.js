import { api } from '../api.js';
import { isPremium, store } from '../store.js';
import { navigate } from '../router.js';
import { esc, icon, initials, plural, timeAgo, toast } from '../ui.js';
import { openAuth } from './auth.js';
import { openPaywall } from './paywall.js';

export async function renderLikes(root) {
  root.innerHTML = `
    <section class="screen screen--likes">
      <header class="hdr">
        <h1>Кто меня лайкнул</h1>
        <div class="hdr__spacer"></div>
        ${isPremium() ? `<span class="badge-plus">${icon('crown')}PARAHUB+</span>` : ''}
      </header>
      <div class="scroll" id="likes-body"></div>
    </section>
  `;

  const host = root.querySelector('#likes-body');

  if (!store.me) {
    host.innerHTML = `
      <div class="empty">
        <span class="empty__icon">${icon('lock')}</span>
        <h3>Список симпатий</h3>
        <p>Войдите, чтобы увидеть, кто вас лайкнул. Лайки — бесплатны, как и лента.</p>
        <button class="btn" data-action="login" style="max-width:230px;margin-top:8px">Войти</button>
      </div>`;
    host.querySelector('[data-action="login"]').addEventListener('click', () => openAuth({}));
    return;
  }

  if (!isPremium()) {
    // the profile payload already carries the number of received likes — no extra request
    const count = Number(store.stats?.likesReceived) || 0;
    const cards = Math.max(4, Math.min(6, count || 4));
    host.innerHTML = `
      <div class="likes-locked">
        <div class="likes-grid likes-locked__grid" aria-hidden="true">
          ${Array.from({ length: cards })
            .map(
              () => `
            <div class="like-card">
              <div class="like-card__ghost">${icon('heart')}</div>
              <div class="like-card__scrim"></div>
            </div>`,
            )
            .join('')}
        </div>
        <div class="likes-locked__overlay">
          <div class="likes-locked__card">
            <span class="likes-locked__lock">${icon('lock')}</span>
            <h3>${
              count > 0
                ? `${count} ${plural(count, 'человек лайкнул', 'человека лайкнули', 'человек лайкнули')} вас`
                : 'Симпатии скрыты'
            }</h3>
            <p>${
              count > 0
                ? 'Имена и анкеты откроются с PARAHUB+ — и вы сможете ответить взаимностью.'
                : 'Как только кто-то вас лайкнет, вы увидите его здесь — с подпиской PARAHUB+.'
            }</p>
            <button class="btn" data-action="paywall" style="margin-top:10px">${icon('crown')} Открыть PARAHUB+</button>
          </div>
        </div>
      </div>
      <p class="form-note">Лайки ставятся бесплатно — платить нужно только за сообщения и просмотр симпатий.</p>`;
    host.querySelector('[data-action="paywall"]').addEventListener('click', () =>
      openPaywall({ reason: 'likes', onSuccess: () => renderLikes(root) }),
    );
    return;
  }

  host.innerHTML = `<p class="form-note" style="text-align:left;margin:0 0 4px">Нажмите на сердце, чтобы ответить взаимностью — и начинайте переписку.</p><div class="likes-grid" id="grid"><div class="skeleton" style="aspect-ratio:3/4"></div><div class="skeleton" style="aspect-ratio:3/4"></div></div>`;

  try {
    const data = await api.get('/api/likes/me');
    const grid = host.querySelector('#grid');
    if (!data.items.length) {
      grid.remove();
      host.insertAdjacentHTML(
        'beforeend',
        `<div class="empty"><span class="empty__icon">${icon('heart')}</span><h3>Пока пусто</h3><p>Лайкните кого-нибудь в ленте — взаимные симпатии появятся здесь.</p><button class="btn" data-action="feed" style="max-width:200px;margin-top:8px">Смотреть ленту</button></div>`,
      );
      host.querySelector('[data-action="feed"]').addEventListener('click', () => navigate('/feed'));
      return;
    }

    grid.innerHTML = data.items.map(likeCard).join('');
    grid.querySelectorAll('.like-card').forEach((card) => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('[data-action="like-back"]')) return;
        navigate(`/u/${card.dataset.id}`);
      });
    });
    grid.querySelectorAll('[data-action="like-back"]').forEach((button) => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation();
        const card = button.closest('.like-card');
        const liked = button.classList.contains('is-liked');
        button.classList.toggle('is-liked', !liked);
        try {
          const result = await api.post(`/api/likes/${card.dataset.id}`);
          button.classList.toggle('is-liked', result.liked);
          toast(result.liked ? 'Взаимно! Теперь можно написать' : 'Лайк убран', 'ok');
        } catch (error) {
          button.classList.toggle('is-liked', liked);
          toast(error.message || 'Не получилось', 'error');
        }
      });
    });
  } catch (error) {
    if (error.isSubscription) {
      openPaywall({ reason: 'likes', onSuccess: () => renderLikes(root) });
      return;
    }
    host.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Ошибка</h3><p>${esc(error.message)}</p></div>`;
  }
}

function likeCard(user) {
  return `
    <div class="like-card" data-id="${esc(user.id)}" role="button" tabindex="0">
      ${
        // monogram card — the demo has no portrait photos, so we keep the identity graphic
        `<div class="like-card__photo">
          <div class="avatar avatar--xl" style="--size:74px">${esc(initials(user.name))}</div>
        </div>`
      }
      <div class="like-card__scrim"></div>
      <button class="like-card__action ${user.likedBack ? 'is-liked' : ''}" type="button" data-action="like-back" aria-label="Ответить взаимностью">
        ${icon('heart')}
      </button>
      <div class="like-card__info">
        <p class="like-card__name">${esc(user.name)}, ${esc(user.age)}</p>
        <p class="like-card__meta">${esc(user.city)} · ${timeAgo(user.likedAt)}</p>
      </div>
    </div>`;
}
