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
        ${state.entries.length ? `<button class="screentest-show-btn" type="button" data-action="watch-show">${icon('play')} Смотреть как шоу</button>` : ''}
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
    host.querySelector('[data-action="watch-show"]')?.addEventListener('click', () => openShow(state.entries, 0));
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

  function openShow(entries, startIndex = 0) {
    if (!entries.length) return;
    let index = Math.max(0, Math.min(entries.length - 1, startIndex));
    let dirty = false;
    let pointerStartY = null;
    let burstTimer = 0;
    const overlay = el('<div class="screentest-show" role="dialog" aria-modal="true" aria-label="Кинопробы в эфире"></div>');
    const previousFocus = document.activeElement;
    document.body.append(overlay);
    document.body.style.overflow = 'hidden';
    metrikaGoal('screen_test_watch', { week: state.weekKey, from: index });

    const go = (nextIndex) => {
      if (nextIndex < 0 || nextIndex >= entries.length || nextIndex === index) return;
      index = nextIndex;
      renderCurrent();
    };

    const close = () => {
      clearTimeout(burstTimer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('hashchange', close);
      overlay.querySelector('video')?.pause();
      overlay.remove();
      document.body.style.overflow = '';
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
      if (dirty) load();
    };

    function onKey(event) {
      if (event.key === 'Escape') {
        close();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        go(index + 1);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        go(index - 1);
      }
    }

    function renderCurrent() {
      const entry = entries[index];
      const voteControl = entry.isOwn
        ? `<div class="screentest-show__vote is-own" aria-label="Ты в кадре">${icon('heart')}<span>${entry.votes}</span><small>Ты в кадре</small></div>`
        : `<button class="screentest-show__vote${entry.voted ? ' is-voted' : ''}" type="button" data-show-vote aria-pressed="${entry.voted}" aria-label="Голосовать за кинопробу">${icon('heart')}<span>${entry.votes}</span><small>${entry.voted ? 'Голос учтён' : 'Голосовать за кинопробу'}</small></button>`;
      overlay.innerHTML = `
        <div class="screentest-show__stage" data-role="show-stage">
          <video class="screentest-show__video" src="${esc(entry.video.url)}"${entry.video.poster ? ` poster="${esc(entry.video.poster)}"` : ''} muted loop playsinline autoplay preload="auto"></video>
          <div class="screentest-show__scrim"></div>
          <header class="screentest-show__top">
            <button class="screentest-show__close" type="button" data-show-close aria-label="Закрыть">${icon('close')}</button>
            <span class="screentest-show__brand">PARAHUB <i>${icon('sparkles')}</i> Кинопробы в эфире</span>
            <span class="screentest-show__counter">${index + 1} / ${entries.length}</span>
          </header>
          <div class="screentest-show__progress" aria-hidden="true">${entries.map((_, i) => `<i class="${i === index ? 'is-active' : i < index ? 'is-done' : ''}"></i>`).join('')}</div>
          <div class="screentest-show__bottom">
            <div class="screentest-show__copy">
              ${entry.isLeading ? '<span class="screentest-show__leader">Лидер недели</span>' : ''}
              ${entry.punchline ? `<p class="screentest-show__punchline" data-i18n-skip>${esc(entry.punchline)}</p>` : ''}
              <div class="screentest-show__author"><b data-i18n-skip>${esc(entry.user.name || 'Участник')}${entry.user.age ? `, ${esc(entry.user.age)}` : ''}</b><span>${esc(entry.user.city || '')}</span></div>
              <a class="screentest-show__profile" href="#/u/${esc(entry.user.id)}">Открыть анкету →</a>
              <span class="screentest-show__hint">Листай ↑ ↓ или стрелками</span>
            </div>
            ${voteControl}
          </div>
          <button class="screentest-show__arrow screentest-show__arrow--prev" type="button" data-show-prev aria-label="Предыдущее видео" ${index === 0 ? 'disabled' : ''}>${icon('back')}</button>
          <button class="screentest-show__arrow screentest-show__arrow--next" type="button" data-show-next aria-label="Следующее видео" ${index === entries.length - 1 ? 'disabled' : ''}>${icon('back')}</button>
        </div>`;
      const stage = overlay.querySelector('[data-role="show-stage"]');
      const video = overlay.querySelector('video');
      video?.play().catch(() => {});
      overlay.querySelector('[data-show-close]').addEventListener('click', close);
      overlay.querySelector('[data-show-prev]')?.addEventListener('click', () => go(index - 1));
      overlay.querySelector('[data-show-next]')?.addEventListener('click', () => go(index + 1));
      overlay.querySelector('.screentest-show__profile')?.addEventListener('click', (event) => {
        event.preventDefault();
        close();
        navigate(`/u/${entry.user.id}`);
      });

      stage.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button, a')) return;
        pointerStartY = event.clientY;
      });
      stage.addEventListener('pointerup', (event) => {
        if (pointerStartY === null) return;
        const deltaY = event.clientY - pointerStartY;
        pointerStartY = null;
        if (Math.abs(deltaY) >= 46) go(deltaY < 0 ? index + 1 : index - 1);
      });
      stage.addEventListener('pointercancel', () => {
        pointerStartY = null;
      });

      overlay.querySelector('[data-show-vote]')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        if (!store.me) {
          close();
          openAuth({});
          return;
        }
        if (button.disabled) return;
        button.disabled = true;
        try {
          const result = await api.post(`/api/screen-tests/${encodeURIComponent(entry.id)}/vote`);
          entry.votes = result.votes;
          entry.voted = result.voted;
          dirty = true;
          metrikaGoal('screen_test_vote', { week: state.weekKey, voted: result.voted, surface: 'show' });
          button.classList.toggle('is-voted', result.voted);
          button.setAttribute('aria-pressed', String(result.voted));
          button.querySelector('span').textContent = String(result.votes);
          button.querySelector('small').textContent = result.voted ? 'Голос учтён' : 'Голос снят';
          button.classList.remove('is-burst');
          void button.offsetWidth;
          button.classList.add('is-burst');
          clearTimeout(burstTimer);
          burstTimer = setTimeout(() => button.classList.remove('is-burst'), 520);
          if (navigator.vibrate) navigator.vibrate(result.voted ? 18 : 8);
        } catch (error) {
          toast(error.message || 'Не получилось', 'error');
        } finally {
          button.disabled = false;
        }
      });
      requestAnimationFrame(() => overlay.querySelector('[data-show-close]')?.focus({ preventScroll: true }));
    }

    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', close);
    renderCurrent();
  }

  await load();
}
