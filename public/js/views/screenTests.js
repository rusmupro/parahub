import { api } from '../api.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { closeSheet, el, esc, icon, openSheet, timeAgo, toast } from '../ui.js';
import { openAuth } from './auth.js';
import { metrikaGoal } from '../metrika.js';

export async function renderScreenTests(root) {
  root.innerHTML = `
    <section class="screen screen--screen-tests">
      <header class="hdr">
        <button class="icon-btn" type="button" data-action="back-requests" aria-label="Назад">${icon('back')}</button>
        <h1>Кинопробы недели</h1>
      </header>
      <div class="scroll" id="screen-tests-body">
        <div class="skeleton" style="height:300px"></div>
      </div>
    </section>`;
  root.querySelector('[data-action="back-requests"]').addEventListener('click', () => navigate('/requests'));
  const host = root.querySelector('#screen-tests-body');
  let state = null;

  async function load() {
    try {
      state = await api.get('/api/screen-tests');
      paint();
    } catch (error) {
      host.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Что-то сломалось</h3><p>${esc(error.message || 'Не удалось загрузить кинопробы')}</p></div>`;
    }
  }

  function entryCard(entry) {
    const voteControl = entry.isOwn
      ? `<span class="screentest-vote screentest-vote--own" aria-label="Голосовать за кинопробу">${icon('heart')}<span>${entry.votes}</span></span>`
      : `<button class="screentest-vote${entry.voted ? ' is-voted' : ''}" type="button" data-vote-id="${esc(entry.id)}" aria-pressed="${entry.voted}" aria-label="Голосовать за кинопробу">${icon('heart')}<span>${entry.votes}</span></button>`;
    return `
      <article class="screentest-card ${entry.isOwn ? 'is-own' : ''}">
        <a href="#/u/${esc(entry.user.id)}" class="screentest-card__media" aria-label="Открыть анкету">
          <video src="${esc(entry.video.url)}"${entry.video.poster ? ` poster="${esc(entry.video.poster)}"` : ''} muted loop playsinline preload="metadata" autoplay></video>
          ${entry.isOwn ? '<span class="screentest-card__own">Ты в кадре</span>' : ''}
          ${entry.isLeading ? '<span class="screentest-card__leader">Лидер недели</span>' : ''}
        </a>
        <div class="screentest-card__body">
          ${entry.punchline ? `<p class="screentest-card__punchline" data-i18n-skip>${esc(entry.punchline)}</p>` : ''}
          <div class="screentest-card__author"><b data-i18n-skip>${esc(entry.user.name || 'Участник')}${entry.user.age ? `, ${esc(entry.user.age)}` : ''}</b><span>${esc(entry.user.city || '')}</span></div>
          <div class="screentest-card__vote">${voteControl}</div>
        </div>
      </article>`;
  }

  function paint() {
    const own = state.entries.find((entry) => entry.isOwn);
    const hasVideo = Number(store.stats?.videos || 0) > 0;
    const action = !store.me
      ? '<button class="btn screentest-cta" type="button" data-action="login">Войти и участвовать</button>'
      : own
        ? `<button class="btn screentest-cta" type="button" data-action="edit-entry">Изменить панчлайн</button>`
        : hasVideo
          ? '<button class="btn screentest-cta" type="button" data-action="enter">Сняться в кинопробе</button>'
          : '<button class="btn screentest-cta" type="button" data-action="record-first">Сначала записать видео</button>';
    host.innerHTML = `
      <section class="screentest-hero">
        <span class="screentest-hero__kicker">Кинопробы недели · выпуск № ${esc(state.number)}</span>
        <h2 class="screentest-hero__theme">${esc(state.theme)}</h2>
        <p class="screentest-hero__lead">Тема меняется каждую неделю. Покажи себя в видео-визитке и добавь один панчлайн — коротко и по-человечески.</p>
        <div class="screentest-hero__meta"><span>${icon('pulse')} До воскресенья, 23:59 МСК</span><span>${state.total} ${state.total === 1 ? 'участник' : 'участников'}</span></div>
        ${action}
        ${own ? `<button class="screentest-hero__leave" type="button" data-action="leave">Убрать из этой недели</button>` : ''}
      </section>
      ${
        state.entries.length
          ? `<div class="screentest-grid">${state.entries.map(entryCard).join('')}</div>`
          : `<div class="empty screentest-empty"><span class="empty__icon">${icon('sparkles')}</span><h3>На этой неделе ещё никто не снялся</h3><p>Будь первым. Тема уже есть — осталось 10 секунд смелости.</p></div>`
      }
      <p class="form-note screentest-footnote">В кинопробе участвует твоя текущая одобренная видео-визитка. Хочешь другой кадр — перезапиши видео в профиле.</p>`;
    host.querySelector('[data-action="login"]')?.addEventListener('click', () => openAuth({}));
    host.querySelector('[data-action="record-first"]')?.addEventListener('click', () => navigate('/me'));
    host.querySelector('[data-action="enter"]')?.addEventListener('click', () => openEntrySheet(state));
    host.querySelector('[data-action="edit-entry"]')?.addEventListener('click', () => openEntrySheet(state, own));
    host.querySelector('[data-action="leave"]')?.addEventListener('click', async () => {
      if (!window.confirm('Убрать видео из кинопробы этой недели?')) return;
      try {
        await api.delete('/api/screen-tests/entry');
        toast('Снято с кинопробы', 'ok');
        await load();
      } catch (error) {
        toast(error.message || 'Не получилось', 'error');
      }
    });
    host.querySelectorAll('a[href^="#/u/"]').forEach((link) => {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        navigate(link.getAttribute('href').slice(1));
      });
    });
    host.querySelectorAll('[data-vote-id]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!store.me) {
          openAuth({});
          return;
        }
        button.disabled = true;
        try {
          const result = await api.post(`/api/screen-tests/${encodeURIComponent(button.dataset.voteId)}/vote`);
          metrikaGoal('screen_test_vote', { week: state.weekKey, voted: result.voted });
          toast(result.voted ? 'Голос учтён' : 'Голос снят', 'ok');
          await load();
        } catch (error) {
          button.disabled = false;
          toast(error.message || 'Не получилось', 'error');
        }
      });
    });
    metrikaGoal('screen_test_open', { week: state.weekKey });
  }

  async function openEntrySheet(current, own) {
    if (!store.me) return openAuth({});
    const sheet = el(`
      <section class="sheet screentest-sheet">
        <div class="sheet__handle"></div>
        <header class="sheet__head">
          <h2 class="sheet__title">${icon('sparkles')} Кинопроба недели</h2>
          <p class="sheet__sub">Тема: «${esc(current.theme)}»</p>
        </header>
        <div class="sheet__body">
          <form data-role="screentest-form" class="request-form">
            <label class="field"><span>Панчлайн к видео</span><input class="input" name="punchline" maxlength="120" value="${esc(own?.punchline || '')}" placeholder="Одна фраза, после которой захочется посмотреть ещё раз" /></label>
            <p class="form-note" style="text-align:left">Панчлайн появится под твоей видео-визиткой в ленте кинопроб. Без него тоже можно.</p>
            <p class="form-note request-form__error" data-role="error" hidden></p>
            <button class="btn btn--wide" type="submit">${own ? 'Сохранить панчлайн' : 'Сняться в кинопробе'}</button>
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
      try {
        const data = Object.fromEntries(new FormData(form).entries());
        await api.post('/api/screen-tests/enter', data);
        metrikaGoal('screen_test_entered', { week: current.weekKey });
        closeSheet();
        toast('Ты в кинопробе недели', 'ok');
        await load();
      } catch (problem) {
        error.hidden = false;
        error.textContent = problem.message || 'Не получилось';
        button.disabled = false;
      }
    });
  }

  await load();
}
