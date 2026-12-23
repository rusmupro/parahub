import { api } from '../api.js';
import { store } from '../store.js';
import { esc, toast } from '../ui.js';
import { openAuth } from './auth.js';
import { metrikaGoal } from '../metrika.js';

async function shareMatch(state) {
  const result = state.result;
  const params = new URLSearchParams({ type: result ? 'match' : 'matchInvite', name: state.creator?.name || store.me?.name || 'PARAHUB' });
  if (result) {
    params.set('percent', result.percent);
    params.set('matches', result.matches);
    params.set('total', result.total);
  }
  const mediaUrl = `${location.origin}/api/pht/share-card.png?${params}`;
  const link = state.telegramLink || state.link;
  const text = result
    ? `Мы совпали на ${result.percent}% в «Совпадём?» от PARAHUB. Проверь, совпадём ли мы!`
    : 'Проверим, совпадём ли мы? Пять лёгких вопросов в PARAHUB.';
  const telegram = window.Telegram?.WebApp;
  try {
    if (telegram?.shareToStory) {
      telegram.shareToStory(mediaUrl, { text, widget_link: { url: link, name: result ? 'Проверь себя' : 'Пройти тест' } });
      return;
    }
    if (navigator.share) {
      await navigator.share({ title: 'Совпадём? · PARAHUB', text, url: link });
      return;
    }
    await navigator.clipboard.writeText(`${text}\n${link}`);
    toast('Текст и ссылка скопированы', 'ok');
  } catch (error) {
    if (error?.name !== 'AbortError') toast('Не удалось поделиться — скопируй ссылку', 'error');
  }
}

export async function renderMatch(root, code) {
  root.innerHTML = `
    <section class="screen screen--pulse">
      <header class="pht-masthead">
        <div class="pht-masthead__meta"><span class="pht-label"><span>ИГРА ДЛЯ ДВОИХ</span></span><span class="pht-issue">совпадём? · выпуск PHT–M</span></div>
        <div class="pht-masthead__bar"><h1>Совпадём <em>PARAHUB</em></h1><span class="pht-chip">5 <small>вопросов</small></span></div>
      </header>
      <div class="scroll pht-scroll" id="match-body"><div class="skeleton" style="height:260px"></div></div>
    </section>`;
  const body = root.querySelector('#match-body');
  if (!store.me) {
    body.innerHTML = `<div class="pht-guest"><span class="pht-label"><span>ПЯТЬ ВОПРОСОВ · ОДИН РЕЗУЛЬТАТ</span></span><h2>Проверим,<br><em>совпадём ли?</em></h2><p>Войдите, чтобы пройти тест для двоих и увидеть общую карточку совпадения.</p><button class="btn" data-action="login">Войти и ответить →</button></div>`;
    body.querySelector('[data-action="login"]').addEventListener('click', () => openAuth({ onSuccess: () => renderMatch(root, code) }));
    return undefined;
  }
  let state;
  try {
    state = await api.get(`/api/pht/match/${encodeURIComponent(code)}`);
  } catch (error) {
    body.innerHTML = `<div class="empty"><span class="empty__icon">${esc('×')}</span><h3>Тест не найден</h3><p>${esc(error.message || 'Приглашение истекло — создай новый тест в «Пульсе».')}</p></div>`;
    return undefined;
  }
  if (!state.isCreator && !state.myAnswers) {
    body.innerHTML = `
      <div class="pht-match-head"><span class="pht-label"><span>ТЕБЯ ПРИГЛАСИЛИ</span></span><h2>${esc(state.creator?.name || 'Кто-то')} хочет<br><em>проверить совпадение.</em></h2><p>Пять вопросов займут меньше минуты. Ответы увидит только владелец теста — и только в виде процента совпадения.</p></div>
      <form class="pht-match-form" id="match-form">
        ${state.questions.map((q, qi) => `<fieldset class="pht-match-q"><legend><span>0${qi + 1}</span>${esc(q.title)}</legend><div class="pht-match-options">${q.options.map((opt, oi) => `<label class="pht-match-opt"><input type="radio" name="q${qi}" value="${oi}" /><span>${esc(opt)}</span></label>`).join('')}</div></fieldset>`).join('')}
        <button class="pht-btn pht-btn--claim pht-btn--wide" type="submit"><span>Узнать совпадение</span><b>→</b></button>
      </form>`;
    body.querySelector('#match-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const answers = state.questions.map((_, i) => form.querySelector(`input[name="q${i}"]:checked`)?.value);
      if (answers.some((value) => value === undefined)) { toast('Ответь на все пять вопросов', 'info'); return; }
      const button = form.querySelector('button[type="submit"]'); button.disabled = true;
      try {
        state = await api.post(`/api/pht/match/${encodeURIComponent(code)}/answer`, { answers: answers.map(Number) });
        metrikaGoal('match_answered');
        paint();
      }
      catch (error) { toast(error.message || 'Не получилось', 'error'); button.disabled = false; }
    });
  } else if (state.isCreator) {
    paintCreator();
  } else paintResult();
  return undefined;

  function resultCard() {
    const r = state.result;
    return `<div class="pht-match-result"><span class="pht-label"><span>ВАШЕ СОВПАДЕНИЕ</span></span><div class="pht-match-result__number">${r.percent}<small>%</small></div><p>Совпало <b>${r.matches} из ${r.total}</b> ответов</p><div class="pht-match-result__bar"><i style="width:${r.percent}%"></i></div></div>`;
  }
  function paintResult() {
    body.innerHTML = `<div class="pht-match-head"><span class="pht-label"><span>РЕЗУЛЬТАТ ГОТОВ</span></span><h2>Вы с ${esc(state.creator?.name || 'создателем')}<br><em>совпадаете.</em></h2></div>${resultCard()}<button class="pht-btn pht-btn--claim pht-btn--wide" type="button" data-share-match><span>Поделиться результатом</span><b>↗</b></button><div class="pht-match-more"><p>Пусть другие тоже проверят себя с ${esc(state.creator?.name || 'создателем')}.</p><button class="pht-btn" type="button" data-copy-match>Скопировать ссылку на тест</button></div>`;
    body.querySelector('[data-share-match]').addEventListener('click', () => void shareMatch(state));
    body.querySelector('[data-copy-match]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(state.link); toast('Ссылка на тест скопирована', 'ok'); } catch { toast(state.link, 'info', 4500); } });
  }
  function paintCreator() {
    body.innerHTML = `<div class="pht-match-head"><span class="pht-label"><span>ТВОЙ ТЕСТ ГОТОВ</span></span><h2>Отправь ссылку<br><em>и проверьте.</em></h2><p>Когда друг ответит на пять вопросов, здесь появится процент совпадения. Каждый друг считается отдельно.</p></div><div class="pht-match-code"><span>КОД</span><b>${esc(state.code)}</b></div><div class="pht-match-actions"><button class="pht-btn pht-btn--claim" type="button" data-share-match>Поделиться тестом ↗</button><button class="pht-btn" type="button" data-copy-match>Скопировать ссылку</button></div><div class="pht-match-responses"><h3>Ответы друзей</h3>${state.responses.length ? state.responses.map((r) => `<div class="pht-match-response"><b>${esc(r.name)}</b><span>${r.percent}%</span></div>`).join('') : '<p class="pht-muted">Пока никто не ответил. Отправь ссылку — и узнаешь первым.</p>'}</div>`;
    body.querySelector('[data-share-match]').addEventListener('click', () => void shareMatch(state));
    body.querySelector('[data-copy-match]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(state.link); toast('Ссылка на тест скопирована', 'ok'); } catch { toast(state.link, 'info', 4500); } });
  }
  function paint() {
    if (state.isCreator) paintCreator(); else if (state.myAnswers && state.result) paintResult(); else if (!state.myAnswers) {
      body.innerHTML = `<div class="pht-match-head"><span class="pht-label"><span>ТЕБЯ ПРИГЛАСИЛИ</span></span><h2>${esc(state.creator?.name || 'Кто-то')} хочет<br><em>проверить совпадение.</em></h2><p>Пять вопросов займут меньше минуты. Ответы увидит только владелец теста — и только в виде процента совпадения.</p></div><form class="pht-match-form" id="match-form">${state.questions.map((q, qi) => `<fieldset class="pht-match-q"><legend><span>0${qi + 1}</span>${esc(q.title)}</legend><div class="pht-match-options">${q.options.map((opt, oi) => `<label class="pht-match-opt"><input type="radio" name="q${qi}" value="${oi}" /><span>${esc(opt)}</span></label>`).join('')}</div></fieldset>`).join('')}<button class="pht-btn pht-btn--claim pht-btn--wide" type="submit"><span>Узнать совпадение</span><b>→</b></button></form>`;
      body.querySelector('#match-form').addEventListener('submit', async (event) => {
        event.preventDefault(); const form = event.currentTarget; const answers = state.questions.map((_, i) => form.querySelector(`input[name="q${i}"]:checked`)?.value);
        if (answers.some((v) => v === undefined)) { toast('Ответь на все пять вопросов', 'info'); return; }
        event.currentTarget.querySelector('button[type="submit"]').disabled = true;
        try {
          state = await api.post(`/api/pht/match/${encodeURIComponent(code)}/answer`, { answers: answers.map(Number) });
          metrikaGoal(state.isCreator ? 'match_created' : 'match_answered');
          paint();
        } catch (error) { toast(error.message || 'Не получилось', 'error'); }
      });
    }
  }
}
