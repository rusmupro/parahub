import { api } from '../api.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { closeSheet, el, esc, icon, openSheet, plural, timeAgo, toast } from '../ui.js';
import { openAuth } from './auth.js';
import { metrikaGoal } from '../metrika.js';

export async function renderRequests(root) {
  root.innerHTML = `
    <section class="screen screen--requests">
      <header class="hdr">
        <h1>Запросы</h1>
        <div class="hdr__spacer"></div>
        <a class="request-new-btn request-new-btn--sparkles" href="#/screen-tests">${icon('sparkles')} Кинопробы</a>
        ${store.me ? `<button class="request-new-btn" type="button" data-action="new-request">${icon('plus')} Новый запрос</button>` : ''}
      </header>
      <div class="scroll" id="requests-body">
        <p class="form-note requests-lead">Кого вы ищете? Напишите запрос — люди откликнутся сами.</p>
        <div id="requests-list"><div class="skeleton" style="height:180px"></div><div class="skeleton" style="height:180px;margin-top:12px"></div></div>
      </div>
    </section>`;

  const host = root.querySelector('#requests-list');
  let state = { items: [], loading: true };

  root.querySelector('[data-action="new-request"]')?.addEventListener('click', () => openCreateSheet());

  function categoryLabel(id) {
    return (store.showcaseCategories || []).find((item) => item.id === id)?.label || '';
  }

  async function load() {
    try {
      const data = await api.get('/api/requests?limit=30');
      state.items = data.items || [];
      paint();
    } catch (error) {
      host.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Что-то сломалось</h3><p>${esc(error.message || 'Не удалось загрузить запросы')}</p></div>`;
    }
  }

  function cardHtml(item) {
    const category = categoryLabel(item.category);
    const count = item.responseCount;
    const label = plural(count, 'отклик', 'отклика', 'откликов');
    return `
      <article class="request-card" data-request="${esc(item.id)}">
        <div class="request-card__top">
          ${category ? `<span class="request-tag">${esc(category)}</span>` : '<span class="request-tag request-tag--muted">Запрос</span>'}
          <span class="request-card__time">${esc(timeAgo(item.createdAt))} · до ${new Date(item.expiresAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</span>
        </div>
        <h3 class="request-card__title" data-i18n-skip>${esc(item.title)}</h3>
        <p class="request-card__body" data-i18n-skip>${esc(item.body)}</p>
        <div class="request-card__author">
          <span class="request-card__avatar">${esc(String(item.user.name || '?').slice(0, 1))}</span>
          <span data-i18n-skip><b>${esc(item.user.name || 'Участник')}${item.user.age ? `, ${esc(item.user.age)}` : ''}</b><small>${esc(item.user.city || item.city)}</small></span>
        </div>
        <div class="request-card__actions">
          <span class="request-card__count">${count} ${label}</span>
          ${
            item.isOwn
              ? `<button class="request-btn" type="button" data-action="responses">${icon('message')} Отклики</button>
                 <button class="request-btn request-btn--ghost" type="button" data-action="delete-request">Удалить</button>`
              : item.responded
                ? `<button class="request-btn" type="button" disabled>Вы откликнулись</button>`
                : store.me
                  ? `<button class="request-btn" type="button" data-action="respond">Откликнуться</button>`
                  : `<button class="request-btn" type="button" data-action="login-request">Войти и откликнуться</button>`
          }
        </div>
        <div class="request-card__responses" data-role="responses" hidden></div>
      </article>`;
  }

  function paint() {
    if (!state.items.length) {
      host.innerHTML = `
        <div class="empty request-empty">
          <span class="empty__icon">${icon('send')}</span>
          <h3>Запросов пока нет</h3>
          <p>Напишите первым: кого вы ищете? Мастера, компанию, человека для отношений или единомышленника.</p>
          ${store.me ? '<button class="btn" type="button" data-action="new-request-empty">Новый запрос</button>' : '<button class="btn" type="button" data-action="login-empty">Войти и создать запрос</button>'}
        </div>`;
      host.querySelector('[data-action="new-request-empty"]')?.addEventListener('click', () => openCreateSheet());
      host.querySelector('[data-action="login-empty"]')?.addEventListener('click', () => openAuth({}));
      return;
    }
    host.innerHTML = state.items.map(cardHtml).join('');

    host.querySelectorAll('.request-card').forEach((card) => {
      const id = card.dataset.request;
      const item = state.items.find((entry) => entry.id === id);
      card.querySelector('[data-action="respond"]')?.addEventListener('click', () => openRespondSheet(item, load));
      card.querySelector('[data-action="login-request"]')?.addEventListener('click', () => openAuth({}));
      card.querySelector('[data-action="delete-request"]')?.addEventListener('click', async () => {
        if (!window.confirm('Удалить запрос?')) return;
        try {
          await api.delete(`/api/requests/${id}`);
          toast('Запрос удалён', 'ok');
          await load();
        } catch (error) {
          toast(error.message || 'Не получилось', 'error');
        }
      });
      card.querySelector('[data-action="responses"]')?.addEventListener('click', () => showResponses(card, id));
    });
  }

  async function showResponses(card, id) {
    const host2 = card.querySelector('[data-role="responses"]');
    if (!host2.hidden) {
      host2.hidden = true;
      return;
    }
    try {
      const data = await api.get(`/api/requests/${id}/responses`);
      metrikaGoal('request_responses_opened');
      host2.innerHTML = data.items.length
        ? data.items
            .map(
              (response) => `
          <div class="request-response${response.video ? ' request-response--video' : ''}">
            ${
              response.video
                ? `<a class="request-response__video" href="#/u/${esc(response.user.id)}" aria-label="Видео-визитка">
                    <video src="${esc(response.video.url)}"${response.video.poster ? ` poster="${esc(response.video.poster)}"` : ''} muted loop playsinline preload="metadata"></video>
                  </a>`
                : ''
            }
            <div class="request-response__content">
              <div class="request-response__head">
                <a href="#/u/${esc(response.user.id)}" data-i18n-skip><b>${esc(response.user.name || 'Участник')}${response.user.age ? `, ${esc(response.user.age)}` : ''}</b><small>${esc(response.user.city || '')}</small></a>
                <span>${esc(timeAgo(response.createdAt))}</span>
              </div>
              <p data-i18n-skip>${esc(response.body)}</p>
            </div>
          </div>`,
            )
            .join('')
        : '<p class="request-response__empty">Откликов пока нет.</p>';
      host2.hidden = false;
      host2.querySelectorAll('a[href^="#/u/"]').forEach((link) => {
        link.addEventListener('click', (event) => {
          event.preventDefault();
          closeSheet();
          navigate(link.getAttribute('href').slice(1));
        });
      });
    } catch (error) {
      toast(error.message || 'Не удалось загрузить отклики', 'error');
    }
  }

  await load();
}

function openCreateSheet() {
  if (!store.me) {
    openAuth({});
    return;
  }
  const cities = (store.cities || []).map((item) => item.city).filter(Boolean);
  const currentCity = store.me.city || cities[0] || '';
  if (currentCity && !cities.includes(currentCity)) cities.unshift(currentCity);
  const categories = store.showcaseCategories || [];
  const sheet = el(`
    <section class="sheet request-sheet">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('send')} Новый запрос</h2>
        <p class="sheet__sub">Кого вы ищете? Коротко, по-человечески. Запрос будет виден 14 дней.</p>
      </header>
      <div class="sheet__body">
        <form data-role="request-form" class="request-form">
          <label class="field"><span>Заголовок</span><input class="input" name="title" maxlength="80" minlength="5" required placeholder="Например: ищу мастера по маникюру" /></label>
          <label class="field"><span>Подробности</span><textarea class="textarea" name="body" maxlength="400" minlength="10" required placeholder="Опишите задачу, район и что для вас важно"></textarea></label>
          <div class="form-row">
            <label class="field"><span>Город</span><select class="input" name="city" required>${cities.map((city) => `<option value="${esc(city)}"${city === currentCity ? ' selected' : ''}>${esc(city)}</option>`).join('')}</select></label>
            <label class="field"><span>Категория</span><select class="input" name="category"><option value="">Без категории</option>${categories.map((cat) => `<option value="${esc(cat.id)}">${esc(cat.label)}</option>`).join('')}</select></label>
          </div>
          <p class="form-note" style="text-align:left">Не указывайте телефон, адрес и другие личные данные — для связи есть чат PARAHUB.</p>
          <p class="form-note request-form__error" data-role="error" hidden></p>
          <button class="btn btn--wide" type="submit">Опубликовать</button>
        </form>
      </div>
    </section>`);
  openSheet(sheet);
  const form = sheet.querySelector('form');
  const error = form.querySelector('[data-role="error"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries());
    button.disabled = true;
    button.textContent = 'Публикуем…';
    try {
      await api.post('/api/requests', data);
      metrikaGoal('request_created', { category: data.category || 'none' });
      closeSheet();
      toast('Запрос опубликован', 'ok');
      await refreshRequests();
    } catch (problem) {
      error.hidden = false;
      error.textContent = problem.message || 'Не получилось опубликовать';
      button.disabled = false;
      button.textContent = 'Опубликовать';
    }
  });
}

function openRespondSheet(item, onDone) {
  if (!store.me) {
    openAuth({});
    return;
  }
  const sheet = el(`
    <section class="sheet request-sheet">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('send')} Откликнуться</h2>
        <p class="sheet__sub">Автор запроса увидит ваш короткий отклик. Не пишите контакты и не переводите деньги вне PARAHUB.</p>
      </header>
      <div class="sheet__body">
        <div class="request-quote" data-i18n-skip><b>${esc(item.title)}</b><span>${esc(item.user.name || 'Участник')} · ${esc(item.city)}</span></div>
        <form data-role="response-form" class="request-form">
          <label class="field"><span>Сообщение</span><textarea class="textarea" name="message" maxlength="280" minlength="2" required placeholder="Напишите коротко, чем можете помочь"></textarea></label>
          <p class="form-note request-form__error" data-role="error" hidden></p>
          <button class="btn btn--wide" type="submit">Отправить</button>
        </form>
      </div>
    </section>`);
  openSheet(sheet);
  const form = sheet.querySelector('form');
  const error = form.querySelector('[data-role="error"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Отправляем…';
    try {
      const data = Object.fromEntries(new FormData(form).entries());
      await api.post(`/api/requests/${item.id}/responses`, data);
      metrikaGoal('request_response_sent', { category: item.category || 'none' });
      closeSheet();
      toast('Отклик отправлен', 'ok');
      await onDone();
    } catch (problem) {
      error.hidden = false;
      error.textContent = problem.message || 'Не удалось отправить';
      button.disabled = false;
      button.textContent = 'Отправить';
    }
  });
}

async function refreshRequests() {
  const view = document.getElementById('view');
  if (view) await renderRequests(view);
}
