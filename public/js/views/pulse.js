import { api } from '../api.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { esc, icon, toast } from '../ui.js';
import { openAuth } from './auth.js';
import { metrikaGoal } from '../metrika.js';

const money = new Intl.NumberFormat('ru-RU');
const when = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const issueDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date());

function n(value) {
  return money.format(Number(value) || 0);
}

function until(ts) {
  if (!ts || ts <= Date.now()) return '';
  const minutes = Math.max(1, Math.ceil((ts - Date.now()) / 60_000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}

/** The bespoke PHT emblem: PARAHUB's echo-heart crossed by a pulse line. */
function phtSigil(extra = '') {
  const heart = 'M12 20.7c-.66 0-1.3-.3-1.82-.78C6.4 16.4 2.6 13.02 2.6 8.76 2.6 5.7 4.9 3.5 7.8 3.5c1.63 0 3.24.8 4.2 2.06.96-1.26 2.57-2.06 4.2-2.06 2.9 0 5.2 2.2 5.2 5.26 0 4.26-3.8 7.64-7.58 11.16-.52.48-1.16.78-1.82.78Z';
  return `<svg class="pht-sigil${extra ? ` ${extra}` : ''}" viewBox="0 0 24 24" aria-hidden="true">
    <path class="pht-sigil__echo" d="${heart}" transform="translate(-1.35 -1.35)"/>
    <path class="pht-sigil__heart" d="${heart}"/>
    <path class="pht-sigil__beat" d="M4.35 12.05h3.15l1.25-3.15 2.75 6.1 1.35-2.95h3.55"/>
  </svg>`;
}

function rewardChip(amount) {
  return `<span class="pht-reward">+${n(amount)} <small>PHT</small></span>`;
}

function sectionHead(kicker, title, aside = '') {
  return `<div class="pht-section-title">
    <div><span class="pht-kicker">${kicker}</span><h2>${title}</h2></div>
    <span class="pht-aside">${aside}</span>
  </div>`;
}

function questCard(quest, data) {
  const pct = Math.round((quest.progress / quest.target) * 100);
  const numbers = { watch: '01', question: '02', video: '03' };
  let action = '';
  if (quest.claimed) {
    action = `<span class="pht-claim pht-claim--done">✓ Получено +${n(quest.reward)} PHT</span>`;
  } else if (quest.ready) {
    action = `<button class="pht-btn pht-btn--claim" type="button" data-claim="${esc(quest.id)}">Забрать ${rewardChip(quest.reward)}</button>`;
  } else if (quest.id === 'watch') {
    action = `<button class="pht-btn" type="button" data-go="/feed">Смотреть ленту <span aria-hidden="true">→</span></button>`;
  } else if (quest.id === 'video') {
    action = `<button class="pht-btn" type="button" data-go="/me">Записать видео <span aria-hidden="true">→</span></button>`;
  }
  const questionBlock =
    quest.id === 'question' && !quest.claimed
      ? `<div class="pht-answer">
          <label class="pht-answer__label" for="pht-answer-field">Твой ответ для полосы дня</label>
          <textarea id="pht-answer-field" class="pht-answer__field" data-answer-field rows="2" maxlength="280" placeholder="Пара строк от первого лица…">${esc(data.question.answer || '')}</textarea>
          <button class="pht-btn pht-btn--claim" type="button" data-answer-submit>
            ${data.question.answer ? 'Сохранить ответ и забрать +10 PHT' : 'Ответить и получить +10 PHT'}
          </button>
        </div>`
      : quest.id === 'question' && data.question.answer
        ? `<blockquote class="pht-answer__saved"><span>«</span>${esc(data.question.answer)}<span>»</span></blockquote>`
        : '';
  return `
    <article class="pht-quest pht-quest--${esc(quest.id)}${quest.ready ? ' is-ready' : ''}${quest.claimed ? ' is-claimed' : ''}">
      <div class="pht-quest__folio"><b>${numbers[quest.id] || '00'}</b><span>/ 03</span></div>
      <div class="pht-quest__body">
        <div class="pht-quest__top">
          <h3>${esc(quest.title)}</h3>
          ${rewardChip(quest.reward)}
        </div>
        <p class="pht-quest__lead">${esc(quest.description)}</p>
        <div class="pht-progress"><i style="width:${quest.claimed ? 100 : pct}%"></i></div>
        <div class="pht-quest__meta">
          <span class="pht-quest__progress">${quest.claimed ? 'Задание закрыто' : `${String(quest.progress).padStart(2, '0')} / ${String(quest.target).padStart(2, '0')}`}</span>
          ${action}
        </div>
        ${questionBlock}
      </div>
    </article>`;
}

function cosmeticPreview(item) {
  if (item.slot === 'frame') {
    return `<span class="pht-mini-avatar pht-mini-avatar--${esc(item.id)}"><span>P</span></span>`;
  }
  if (item.slot === 'badge') {
    return `<span class="pht-mini-badge pht-mini-badge--${esc(item.id)}">${item.id === 'badge_heart' ? 'сердце' : 'искра'}</span>`;
  }
  return '<span class="pht-mini-name">имя</span>';
}

function cosmeticCard(item, balance) {
  let button = '';
  if (!item.owned) {
    if (item.rewardOnly) {
      button = '<span class="pht-claim pht-claim--done">За серию из 7 дней</span>';
    } else if (balance < item.price) {
      button = `<span class="pht-claim pht-claim--muted">Ещё ${n(item.price - balance)} PHT</span>`;
    } else {
      button = `<button class="pht-btn pht-btn--claim" type="button" data-buy-item="${esc(item.id)}">Купить · ${n(item.price)} PHT</button>`;
    }
  } else if (item.active) {
    button = `<button class="pht-btn pht-btn--quiet" type="button" data-unequip="${esc(item.slot)}">Снять</button>`;
  } else {
    button = `<button class="pht-btn" type="button" data-equip="${esc(item.id)}">Надеть</button>`;
  }
  return `
    <article class="pht-cosmetic pht-cosmetic--${esc(item.slot)} pht-cosmetic--${esc(item.id)}${item.active ? ' is-active' : ''}">
      <div class="pht-cosmetic__preview">${cosmeticPreview(item)}</div>
      <div class="pht-cosmetic__body">
        <h3>${esc(item.title)}</h3>
        <p>${esc(item.description)}</p>
        <div class="pht-cosmetic__foot">
          <span class="pht-cosmetic__price">${item.rewardOnly ? 'Награда' : `${n(item.price)} PHT`}</span>
          ${item.active ? '<span class="pht-active-tag">На тебе</span>' : ''}
          ${button}
        </div>
      </div>
    </article>`;
}

function ledgerRows(rows) {
  if (!rows.length) return '<p class="pht-muted pht-ledger__empty">Чистая страница. Первая запись появится после первого задания.</p>';
  return `<div class="pht-ledger__rows">${rows
    .map(
      (row) => `
      <div class="pht-ledger__row">
        <div><b>${esc(row.note || 'Операция PHT')}</b><span>${esc(when.format(new Date(row.createdAt)))}</span></div>
        <strong class="${row.amount > 0 ? 'is-plus' : 'is-minus'}">${row.amount > 0 ? '+' : ''}${n(row.amount)} <small>PHT</small></strong>
      </div>`,
    )
    .join('')}</div>`;
}

function seasonBlock(data) {
  const season = data.season;
  return `<section class="pht-season">
    ${sectionHead(`СЕЗОННЫЙ ВЫПУСК <span class="pht-slash">/</span> ${esc(season.issue)}`, `${esc(season.theme.title)}<em>.</em>`, 'до понедельника')}
    <p class="pht-season__lead">${esc(season.theme.subtitle)}</p>
    <div class="pht-season__tasks">
      ${season.tasks.map((task, index) => `<article class="pht-season-task${task.claimed ? ' is-claimed' : ''}">
        <div class="pht-season-task__no">${String(index + 1).padStart(2, '0')}</div>
        <div class="pht-season-task__body">
          <div><h3>${esc(task.title)}</h3><p>${esc(task.description)}</p></div>
          <span class="pht-season-task__state">${task.claimed ? `+${task.reward} PHT получено` : `${task.progress} / ${task.target}`}</span>
          <div class="pht-season-task__line"><i style="width:${Math.round((task.progress / task.target) * 100)}%"></i></div>
        </div>
      </article>`).join('')}
    </div>
    <div class="pht-season__bonus${season.bonus.claimed ? ' is-claimed' : ''}">
      <b>${season.bonus.claimed ? 'Сезон закрыт' : 'Все три задания'}</b>
      <span>${season.bonus.claimed ? 'Коллекционная обложка уже в твоей коллекции' : `+${season.bonus.reward} PHT и коллекционная обложка`}</span>
    </div>
  </section>`;
}

function duoBlock(data) {
  const duo = data.duo;
  let inner = '';
  if (!duo) {
    inner = `<div class="pht-duo__empty"><p>Семь дружных дней по 15 PHT вдвоём. Каждый закрытый день — <b>+10 PHT</b> обоим, а за семь дней — ещё <b>+100 PHT</b> и общая рамка «Двойной пульс».</p></div>
      <button class="pht-btn pht-btn--claim pht-btn--wide" type="button" data-duo-invite><span>Создать приглашение</span><b>→</b></button>`;
  } else if (duo.status === 'pending') {
    inner = `<div class="pht-duo__invite">
        <span class="pht-kicker">КОД ПРИГЛАШЕНИЯ</span>
        <input class="pht-duo__code" type="text" readonly value="${esc(duo.inviteCode || '')}" aria-label="Код приглашения" id="pht-duo-code" />
        <p>Отправь другу ссылку или код. Когда он откроет её в Telegram и войдёт, ваша пара начнётся.</p>
        <div class="pht-duo__actions">
          <button class="pht-btn" type="button" data-duo-copy>Скопировать ссылку</button>
          <button class="pht-btn" type="button" data-duo-share>Поделиться в Telegram ↗</button>
        </div>
        <button class="pht-text-btn" type="button" data-duo-cancel>Отменить приглашение</button>
      </div>`;
  } else {
    const active = duo.status === 'active';
    const completed = duo.status === 'completed';
    inner = `<div class="pht-duo__partner">
        <div><span class="pht-kicker">${duo.creator ? 'ТВОЙ НАПАРНИК' : 'ТЫ В ПАРЕ С'}</span><h3>${esc(duo.partner?.name || 'Друг')}${!duo.creator ? ` <em>тебя пригласил(а)</em>` : ''}</h3></div>
        <div class="pht-duo__score"><b>${duo.successfulDays}</b><span>/ ${duo.requiredDays} дней</span></div>
      </div>
      <div class="pht-duo__today"><span>Сегодня: ты <b>${duo.today?.mine || 0}/${duo.target}</b></span><span>${esc(duo.partner?.name || 'Партнёр')} <b>${duo.today?.partner || 0}/${duo.target}</b></span></div>
      <div class="pht-duo__dots">${Array.from({ length: duo.requiredDays }, (_, i) => `<span class="${i < duo.successfulDays ? 'is-done' : ''}">${i + 1}</span>`).join('')}</div>
      <p class="pht-duo__note">${completed ? 'Семь дней вместе — Pair-рамка твоя. Красивый финиш!' : active ? `До закрытия пары осталось ${Math.max(0, Math.ceil((duo.expiresAt - Date.now()) / 86400000))} дн. Успейте набрать по ${duo.target} PHT в один день.` : 'Окно из десяти дней закончилось. Можно начать новую пару.'}</p>
      <div class="pht-duo__actions">${!active ? '<button class="pht-btn" type="button" data-duo-invite>Начать новую пару</button>' : ''}${active || completed ? '<button class="pht-btn pht-btn--claim" type="button" data-share="duo">Поделиться парой ↗</button>' : ''}</div>`;
  }
  return `<section class="pht-duo${duo?.status === 'completed' ? ' is-complete' : ''}">
    ${sectionHead('СОВМЕСТНАЯ ПОЛОСА <span class="pht-slash">/</span> ПАРНЫЙ ПУЛЬС', 'Вдвоём <em>ритмичнее.</em>', '7 дней · 10 дней на попытку')}
    ${inner}
  </section>`;
}

function trophiesBlock(data) {
  const trophies = data.trophies;
  return `<section class="pht-trophies">
    ${sectionHead(`КОЛЛЕКЦИЯ <span class="pht-slash">/</span> ОБЛОЖКИ`, 'Твои <em>выпуски.</em>', `открыто ${trophies.total} из ${trophies.items.length}`)}
    <div class="pht-cover-grid">
      ${trophies.items.map((item) => `<article class="pht-trophy${item.unlocked ? ' is-open' : ''}${item.featured ? ' is-featured' : ''}">
        <div class="pht-trophy__art"><span class="pht-trophy__issue">№ ${esc(item.issue)}</span><b>${esc(item.title.split(' ')[0])}</b><i>${item.unlocked ? 'PARAHUB' : 'закрыто'}</i></div>
        <h3>${esc(item.title)}</h3>
        <p>${esc(item.description)}</p>
        ${item.unlocked && item.editable ? (item.featured
          ? `<button class="pht-text-btn" type="button" data-cover-feature="">Убрать с анкеты</button>`
          : `<button class="pht-btn" type="button" data-cover-feature="${esc(item.id)}">На анкету</button>`) : item.featured ? '<span class="pht-trophy__on">На твоей анкете</span>' : ''}
        ${item.unlocked ? `<button class="pht-text-btn" type="button" data-share-trophy="${esc(item.id)}">Поделиться обложкой ↗</button>` : ''}
      </article>`).join('')}
    </div>
  </section>`;
}

function telegramBlock(data) {
  const tg = data.telegram;
  return `<section class="pht-tg">
    <div class="pht-tg__head"><span class="pht-kicker">ТЕЛЕГРАМ-ДИСПЕТЧЕР</span><span class="pht-tg__status">${tg.linked ? 'бот на связи' : 'бот ждёт'}</span></div>
    <h2>Напоминай <em>мне.</em></h2>
    <p>${esc(tg.note)}</p>
    ${tg.linked
      ? `<div class="pht-tg__controls"><label>Время напоминания
            <select class="pht-tg__hour" data-tg-hour>${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === tg.hour ? ' selected' : ''}>${String(h).padStart(2, '0')}:00 МСК</option>`).join('')}</select></label>
          <button class="pht-btn ${tg.enabled ? '' : 'pht-btn--claim'}" type="button" data-tg-toggle>${tg.enabled ? 'Выключить' : 'Включить напоминания'}</button>
        </div>`
      : `<a class="pht-btn pht-btn--claim pht-tg__open" href="${esc(tg.botLink)}" target="_blank" rel="noopener">Открыть бота →</a><p class="pht-muted pht-tg__hint">Войди в PARAHUB через Telegram — тогда бот узнает твою анкету и сможет присылать пульс дня.</p>`}
  </section>`;
}

function boardBlock(data) {
  if (!data.board?.length) return '';
  return `<section class="pht-board">
    ${sectionHead('ПУЛЬС НЕДЕЛИ <span class="pht-slash">/</span> ЖИВАЯ ЛЕНТА', 'Лучшие <em>ритмы.</em>', 'реальные участники')}
    <div class="pht-board__rows">${data.board.map((row, index) => `<div class="pht-board__row"><span class="pht-board__place">${String(index + 1).padStart(2, '0')}</span><b>${esc(row.name || 'Участник')}</b><strong>+${n(row.earned)} PHT</strong></div>`).join('')}</div>
  </section>`;
}

function challengeBlock(data) {
  const c = data.challenge;
  return `<section class="pht-challenge">
    <span class="pht-label"><span>ЧЕЛЛЕНДЖ «10 СЕКУНД»</span></span>
    <h3>${esc(c.prompt)}</h3>
    <p>Тема недели «${esc(c.theme)}». Запиши короткий видео-ответ — лучшие попадут в редакционный выпуск.</p>
    <button class="pht-btn ${c.submitted ? '' : 'pht-btn--claim'} pht-btn--wide" type="button" data-go="/me"><span>${esc(c.cta)}</span><b>→</b></button>
    ${c.entries?.length ? `<div class="pht-challenge__entries"><span class="pht-kicker">УЖЕ ОТВЕТИЛИ НА ЭТОЙ НЕДЕЛЕ</span>${c.entries.map((entry) => `<button type="button" data-go="/u/${esc(entry.id)}"><b>${esc(entry.name)}, ${esc(entry.age)}</b><span>смотреть →</span></button>`).join('')}</div>` : ''}
  </section>`;
}

function matchBlock(data) {
  const m = data.match;
  return `<section class="pht-match-teaser">
    <span class="pht-label"><span>ИГРА ДЛЯ ДВОИХ</span></span>
    <h3>Совпадём <em>на 100%?</em></h3>
    <p>Пять лёгких вопросов. Отправь тест другу или человеку, который нравится, — и узнайте процент совпадения. Ответы видны только как результат.</p>
    <button class="pht-btn pht-btn--claim pht-btn--wide" type="button" data-go="${m ? `/match/${esc(m.code)}` : '/match/new'}"><span>${m ? `Открыть тест · ответов ${m.responses?.length || 0}` : 'Придумать свои ответы'}</span><b>→</b></button>
  </section>`;
}

async function sharePulseResult(type, data, extra = {}) {
  metrikaGoal('pht_share_click');
  const params = new URLSearchParams({ type });
  if (type === 'rhythm') {
    params.set('hits', data.rhythm.hits);
    params.set('total', data.rhythm.total);
    params.set('reward', data.rhythm.reward);
  } else if (type === 'streak') {
    params.set('streak', data.streak.current);
  } else if (type === 'issue') {
    params.set('streak', data.streak.current);
    if (store.me?.name) params.set('name', store.me.name);
  } else if (type === 'duo') {
    params.set('days', data.duo?.successfulDays || 0);
    if (data.duo?.partner?.name) params.set('name', data.duo.partner.name);
  } else if (type === 'trophy') {
    params.set('issue', extra.issue || '');
    params.set('title', extra.title || '');
    params.set('description', extra.description || '');
    if (store.me?.name) params.set('name', store.me.name);
  }
  const refLink = `https://t.me/parahub_app?startapp=ref_${encodeURIComponent(data.shareCode || '')}`;
  const texts = {
    rhythm: `Поймал(а) ${data.rhythm.hits} из ${data.rhythm.total} ударов в «Ритме PHT» и заработал(а) +${data.rhythm.reward} PHT. Повторишь ритм?`,
    streak: `Моя серия в «Пульсе PARAHUB» — ${data.streak.current} дней подряд. Присоединяйся!`,
    issue: `Мой личный выпуск «Пульса PARAHUB»: ${data.streak.current} дней на пульсе, ${data.balance} PHT на балансе. Собери свой!`,
    duo: `Мы с ${data.duo?.partner?.name || 'другом'} держим «Парный пульс»: ${data.duo?.successfulDays || 0} из 7 дней вместе. Присоединяйся!`,
    trophy: `У меня новая коллекционная обложка «${extra.title || 'PARAHUB'}» в «Пульсе». Собирай свои!`,
  };
  const text = texts[type] || texts.streak;
  const mediaUrl = `${location.origin}/api/pht/share-card.png?${params}`;
  const telegram = window.Telegram?.WebApp;
  try {
    if (telegram?.shareToStory) {
      telegram.shareToStory(mediaUrl, { text, widget_link: { url: refLink, name: 'Открыть Пульс PARAHUB' } });
      return;
    }
    if (navigator.share) {
      await navigator.share({ title: 'Пульс PARAHUB', text, url: refLink });
      return;
    }
    await navigator.clipboard.writeText(`${text}\n${refLink}`);
    toast('Текст и ссылка скопированы — вставь в Telegram', 'ok');
  } catch (error) {
    if (error?.name !== 'AbortError') toast('Не получилось поделиться — попробуй ещё раз', 'error');
  }
}

export async function renderPulse(root) {
  root.innerHTML = `
    <section class="screen screen--pulse">
      <header class="pht-masthead">
        <div class="pht-masthead__meta">
          <span class="pht-label"><span>КОМИКС-ЖУРНАЛ</span></span>
          <span class="pht-issue">выпуск № PHT–01</span>
        </div>
        <div class="pht-masthead__bar">
          <h1>Пульс <em>PARAHUB</em></h1>
          <span class="pht-chip" data-role="pht-header-balance"><span class="pht-chip__mark">${phtSigil()}</span><span class="pht-chip__sum"><b>—</b><small>PHT</small></span></span>
        </div>
      </header>
      <div class="scroll pht-scroll" id="pulse-body"><div class="skeleton" style="height:260px"></div></div>
    </section>`;

  const body = root.querySelector('#pulse-body');
  if (!store.me) {
    body.innerHTML = `
      <div class="pht-guest">
        <span class="pht-label"><span>ТОЛЬКО ДЛЯ СВОИХ</span></span>
        <h2>Пульс<br><em>начинается</em><br>с тебя.</h2>
        <p>Войдите, чтобы копить PHT за просмотры, вопросы и видео, а потом тратить их на бусты, косметику и подарки.</p>
        <button class="btn" data-action="login">Войти и открыть выпуск →</button>
      </div>`;
    body.querySelector('[data-action="login"]').addEventListener('click', () => openAuth({ hint: 'Войдите, чтобы открыть «Пульс PARAHUB».', onSuccess: () => renderPulse(root) }));
    return undefined;
  }

  let data = null;
  let disposed = false;
  let game = null;
  let timer = 0;
  let raf = 0;
  let keyHandler = null;

  function stopGameTimers() {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (keyHandler) window.removeEventListener('keydown', keyHandler);
    game = null;
    keyHandler = null;
  }

  function paint() {
    const top = body.scrollTop;
    if (!data) return;
    const q = data.quests;
    const streak = data.streak;
    const progress = streak.current % 7 === 0 && streak.current > 0 ? 7 : streak.current % 7;
    const gameDone = data.rhythm.played;
    const activeBoost = data.boostUntil && data.boostUntil > Date.now();
    const daysWord = streak.current === 1 ? 'день подряд' : streak.current > 1 && streak.current < 5 ? 'дня подряд' : 'дней подряд';
    const lead = data.balance > 0 ? 'Твой ритм услышан. <em>Продолжай.</em>' : 'Начни с одного удара сердца. <em>Дальше — ритм.</em>';
    body.innerHTML = `
      <section class="pht-cover">
        <span class="pht-cover__tape" aria-hidden="true"></span>
        <div class="pht-cover__mast">
          <span class="pht-kicker">ТВОЙ БАЛАНС</span>
          <span class="pht-cover__date">${esc(issueDate)}</span>
        </div>
        <div class="pht-cover__row">
          <div class="pht-cover__amount"><span class="pht-cover__number">${n(data.balance)}</span><span class="pht-cover__unit">PHT</span></div>
          <div class="pht-streak${streak.current >= 7 ? ' is-hot' : ''}">
            <span class="pht-streak__over">серия</span>
            <b>${n(streak.current)}</b>
            <span class="pht-streak__under">${daysWord}</span>
          </div>
        </div>
        <p class="pht-cover__lead">${lead}</p>
        <div class="pht-week" aria-label="Серия ${streak.current} дней">
          ${Array.from({ length: 7 }, (_, index) => `<span class="${index < progress ? 'is-done' : ''}${index === 6 ? ' is-chest' : ''}"><b>${index + 1}</b></span>`).join('')}
        </div>
        <div class="pht-streak__caption">
          <span>${streak.current ? `До сундука ${Math.max(0, 7 - progress)} дн.` : 'Начни серию сегодня'}</span>
          <span>+${streak.chestReward} PHT за 7 дней</span>
        </div>
        <button class="pht-charge${data.daily.charged ? ' is-done' : ''}" type="button" data-action="charge"${data.daily.charged ? ' disabled' : ''}>
          ${data.daily.charged ? '<span>Пульс дня заряжен</span><b>✓</b>' : '<span>Зарядить пульс дня</span><b>+5 PHT <i>→</i></b>'}
        </button>
        ${activeBoost ? `<p class="pht-boost-active"><span>★</span> Анкета в топе ещё ${until(data.boostUntil)}</p>` : ''}
        ${data.daily.charged && data.streak.current > 0 ? `<div class="pht-share-row"><button class="pht-share-link" type="button" data-share="streak">Серия в Telegram <span>↗</span></button><button class="pht-share-link" type="button" data-share="issue">Мой выпуск <span>↗</span></button></div>` : ''}
      </section>

      ${sectionHead('ПОЛОСА 01 <span class="pht-slash">/</span> ЕЖЕДНЕВНО', 'Задания <em>дня</em>', 'сброс в 00:00 МСК')}
      <div class="pht-quests">
        ${q.filter((quest) => quest.id !== 'daily').map((quest) => questCard(quest, data)).join('')}
      </div>

      ${seasonBlock(data)}

      ${challengeBlock(data)}

      <section class="pht-game">
        <div class="pht-game__head">
          <div>
            <span class="pht-kicker pht-kicker--light">ПОЛОСА 02 <span class="pht-slash">/</span> МИНИ-ИГРА</span>
            <h2>Ритм <em>PHT</em></h2>
            <p>Поймай восемь ударов сердца. Жми на сердце, когда оно вспыхивает.</p>
          </div>
          <span class="pht-game__tag">до<br><b>+${data.rhythm.maxReward}</b><br>PHT</span>
        </div>
        <div class="pht-rhythm${game ? ' is-live' : ''}" data-role="rhythm" role="button" tabindex="0" aria-label="Ловить ритм">
          <div class="pht-rhythm__ring"></div>
          <div class="pht-rhythm__heart">${phtSigil()}</div>
          <span class="pht-rhythm__hint" data-role="rhythm-hint">${game ? 'Приготовься…' : gameDone ? `Поймано ${data.rhythm.hits} из ${data.rhythm.total} · +${data.rhythm.reward} PHT` : 'Один удар — одно нажатие'}</span>
        </div>
        ${gameDone ? `<p class="pht-rhythm__done">Сегодняшний раунд пройден. Следующий — завтра.</p><button class="pht-btn pht-btn--wide pht-btn--share" type="button" data-share="rhythm"><span>Поделиться результатом</span><b>↗</b></button>` : `<button class="pht-btn pht-btn--wide" type="button" data-action="play"${game ? ' disabled' : ''}>${game ? '<span>Лови ритм…</span>' : '<span>Начать раунд</span><b>→</b>'}</button>`}
      </section>

      ${duoBlock(data)}

      ${matchBlock(data)}

      <section class="pht-bonus">
        <span class="pht-bonus__stamp">+${data.bonus.referral.reward}<small>PHT</small></span>
        <div>
          <span class="pht-kicker">ОБЪЯВЛЕНИЕ В НОМЕРЕ</span>
          <h3>Пригласи <em>своего.</em></h3>
          <p>${esc(data.bonus.referral.description)}</p>
        </div>
        <button class="pht-btn" type="button" data-go="/me">Пригласить <span aria-hidden="true">→</span></button>
      </section>

      ${sectionHead('ПОЛОСА 03 <span class="pht-slash">/</span> МАГАЗИН', 'Потратить <em>с умом.</em>', 'внутренние баллы')}
      <p class="pht-shop-note"><mark>PHT</mark> нельзя купить, передать другому человеку или обменять на деньги. Бусты поднимают анкету в ленте после модерации.</p>

      <section class="pht-shop-block">
        <h3 class="pht-subtitle"><span>01</span> Поднять анкету</h3>
        <div class="pht-boosts">
          ${data.shop.boosts
            .map(
              (plan) => `
            <button class="pht-boost" type="button" data-buy-boost="${esc(plan.id)}"${data.balance < plan.price ? ' disabled' : ''}>
              <b>${esc(plan.title)}</b>
              <span>${n(plan.price)} PHT</span>
            </button>`,
            )
            .join('')}
        </div>
      </section>

      <section class="pht-shop-block">
        <h3 class="pht-subtitle"><span>02</span> Второй шанс</h3>
        ${
          data.shop.secondChance.available
            ? `<div class="pht-second">
                <div><b>Вернуть последний пропуск</b><p>Ты пропустил(а): ${esc(data.shop.secondChance.target.name)}, ${esc(data.shop.secondChance.target.age)}</p></div>
                <button class="pht-btn pht-btn--claim" type="button" data-action="second-chance"${data.balance < data.shop.secondChance.price ? ' disabled' : ''}>Вернуть · ${data.shop.secondChance.price} PHT</button>
              </div>`
            : '<p class="pht-muted">Пропущенных анкет пока нет — полоса чистая.</p>'
        }
      </section>

      <section class="pht-shop-block">
        <h3 class="pht-subtitle"><span>03</span> Косметика для анкеты</h3>
        <div class="pht-cosmetics">
          ${data.shop.cosmetics.map((item) => cosmeticCard(item, data.balance)).join('')}
        </div>
      </section>

      ${trophiesBlock(data)}

      ${boardBlock(data)}

      <section class="pht-gifts-received">
        ${sectionHead('ПОЛОСА 04 <span class="pht-slash">/</span> ПОДАРКИ', 'Тебе <em>передали.</em>', 'от других пользователей')}
        ${
          data.gifts.received.length
            ? `<div class="pht-gift-row">${data.gifts.received
                .map((gift) => `<div class="pht-gift-chip"><span class="pht-gift-chip__mono">${esc((gift.gift?.title || 'П').slice(0, 1))}</span><b>${esc(gift.gift?.title || 'Подарок')}</b><small>от ${esc(gift.giverName)}</small></div>`)
                .join('')}</div>`
            : `<p class="pht-muted pht-gifts-empty">Пока никого. Открывай чужую анкету и жми <b>«Подарить за PHT»</b> — подарок появится у человека на этой полосе.</p>`
        }
      </section>

      ${telegramBlock(data)}

      <details class="pht-ledger">
        <summary><span>Архив операций</span><span>${data.ledger.length} записей</span></summary>
        ${ledgerRows(data.ledger)}
      </details>
      <p class="pht-fine"><mark>PHT</mark> — внутренние баллы PARAHUB. Не криптовалюта, не деньги и не инвестиция. Баланс не передаётся другим пользователям и не выводится.</p>
      <p class="pht-colophon">КОМИКС-ЖУРНАЛ PARAHUB <span>•</span> выпуск № PHT–01 <span>•</span> напечатано для тебя</p>
    `;
    body.scrollTop = top;
    const headerBalance = root.querySelector('[data-role="pht-header-balance"] b');
    if (headerBalance) headerBalance.textContent = n(data.balance);
    wire();
  }

  async function refresh(keepScroll = true) {
    if (disposed) return;
    const scrollTop = body.scrollTop;
    try {
      data = await api.get('/api/pht/state');
      if (disposed) return;
      paint();
      if (keepScroll) body.scrollTop = scrollTop;
    } catch (error) {
      if (disposed) return;
      if (error.isAuth) {
        body.innerHTML = `<div class="empty"><p>Сессия истекла. Войдите снова.</p></div>`;
      } else {
        body.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Пульс не отвечает</h3><p>${esc(error.message || 'Попробуйте ещё раз')}</p></div>`;
      }
    }
  }

  async function busy(button, fn) {
    if (button) button.disabled = true;
    try {
      await fn();
    } catch (error) {
      toast(error.message || 'Не получилось', 'error');
      if (button && button.isConnected) button.disabled = false;
    }
  }

  function wire() {
    body.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.go)));

    const charge = body.querySelector('[data-action="charge"]');
    charge?.addEventListener('click', () =>
      busy(charge, async () => {
        const result = await api.post('/api/pht/claim', { quest: 'daily' });
        metrikaGoal('pulse_daily_charge');
        toast(`Пульс дня заряжен: +${result.amount} PHT${result.streak > 1 ? ` · серия ${result.streak}` : ''}`, 'ok');
        await refresh();
      }),
    );

    body.querySelectorAll('[data-claim]').forEach((button) =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          const result = await api.post('/api/pht/claim', { quest: button.dataset.claim });
          toast(`Получено +${result.amount} PHT`, 'ok');
          await refresh();
        }),
      ),
    );

    body.querySelector('[data-answer-submit]')?.addEventListener('click', (event) =>
      busy(event.currentTarget, async () => {
        const text = body.querySelector('[data-answer-field]')?.value.trim() || '';
        await api.post('/api/pht/answer', { text });
        const result = await api.post('/api/pht/claim', { quest: 'question' });
        toast(`Ответ сохранён · +${result.amount} PHT`, 'ok');
        await refresh();
      }),
    );

    body.querySelector('[data-action="play"]')?.addEventListener('click', () => startRound());

    body.querySelectorAll('[data-buy-boost]').forEach((button) =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          const result = await api.post('/api/pht/shop/boost', { plan: button.dataset.buyBoost });
          toast(`Буст «${result.plan.title}» активирован`, 'ok');
          await refresh();
        }),
      ),
    );

    body.querySelector('[data-action="second-chance"]')?.addEventListener('click', (event) =>
      busy(event.currentTarget, async () => {
        const result = await api.post('/api/pht/shop/second-chance', {});
        toast(`Возвращаем ${result.target.name}…`, 'ok');
        navigate(`/u/${result.target.id}`);
      }),
    );

    body.querySelectorAll('[data-buy-item]').forEach((button) =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          const result = await api.post('/api/pht/shop/cosmetic', { itemId: button.dataset.buyItem });
          toast(`${result.item.title} — теперь твоя`, 'ok');
          await refresh();
        }),
      ),
    );
    body.querySelectorAll('[data-equip]').forEach((button) =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          await api.post('/api/pht/shop/equip', { itemId: button.dataset.equip });
          await refresh();
        }),
      ),
    );
    body.querySelectorAll('[data-unequip]').forEach((button) =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          await api.post('/api/pht/shop/equip', { itemId: null, slot: button.dataset.unequip });
          await refresh();
        }),
      ),
    );

    body.querySelectorAll('[data-share]').forEach((button) =>
      button.addEventListener('click', () => void sharePulseResult(button.dataset.share, data)),
    );
    body.querySelectorAll('[data-share-trophy]').forEach((button) =>
      button.addEventListener('click', () => {
        const item = data.trophies.items.find((entry) => entry.id === button.dataset.shareTrophy);
        if (item) void sharePulseResult('trophy', data, item);
      }),
    );

    body.querySelector('[data-duo-invite]')?.addEventListener('click', (event) =>
      busy(event.currentTarget, async () => {
        const duo = await api.post('/api/pht/duo/invite', {});
        metrikaGoal('duo_invite_created');
        toast('Приглашение в «Парный пульс» создано', 'ok');
        data = { ...data, duo };
        paint();
      }),
    );
    body.querySelector('[data-duo-copy]')?.addEventListener('click', async (event) => {
      const link = data.duo?.link || data.duo?.telegramLink || '';
      try {
        await navigator.clipboard.writeText(link);
        toast('Ссылка-приглашение скопирована', 'ok');
      } catch {
        toast('Не удалось скопировать — выдели код и отправь вручную', 'error');
      }
      event.currentTarget.blur();
    });
    body.querySelector('[data-duo-share]')?.addEventListener('click', () => {
      const link = data.duo?.link || data.duo?.telegramLink || '';
      const text = `Приглашаю тебя в «Парный пульс» PARAHUB — семь дней по 15 PHT вдвоём. Открой приглашение: ${link}`;
      const telegram = window.Telegram?.WebApp;
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
      if (telegram?.openTelegramLink) telegram.openTelegramLink(shareUrl);
      else window.open(shareUrl, '_blank', 'noopener');
    });
    body.querySelector('[data-duo-cancel]')?.addEventListener('click', (event) =>
      busy(event.currentTarget, async () => {
        await api.post('/api/pht/duo/cancel', {});
        toast('Приглашение отменено', 'ok');
        await refresh();
      }),
    );
    body.querySelectorAll('[data-cover-feature]').forEach((button) =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          const itemId = button.dataset.coverFeature || null;
          await api.post('/api/pht/trophies/feature', { itemId });
          toast(itemId ? 'Обложка теперь на твоей анкете' : 'Обложка убрана с анкеты', 'ok');
          await refresh();
        }),
      ),
    );
    body.querySelector('[data-tg-toggle]')?.addEventListener('click', (event) =>
      busy(event.currentTarget, async () => {
        const result = await api.post('/api/pht/telegram', { enabled: !data.telegram.enabled, hour: Number(data.telegram.hour) });
        data.telegram = result;
        toast(result.enabled ? 'Напоминания в Telegram включены' : 'Напоминания выключены', 'ok');
        await refresh();
      }),
    );
    body.querySelector('[data-tg-hour]')?.addEventListener('change', (event) =>
      busy(event.currentTarget, async () => {
        const result = await api.post('/api/pht/telegram', { enabled: data.telegram.enabled, hour: Number(event.currentTarget.value) });
        data.telegram = result;
        toast(`Время напоминания: ${String(result.hour).padStart(2, '0')}:00 МСК`, 'ok');
        await refresh();
      }),
    );
  }

  async function finishRound() {
    if (!game || disposed) return;
    const current = game;
    stopGameTimers();
    try {
      const result = await api.post('/api/pht/rhythm/finish', { sessionId: current.sessionId, taps: current.taps });
      toast(`Ритм: поймано ${result.hits} из ${result.total} · +${result.reward} PHT`, result.reward ? 'ok' : 'info');
    } catch (error) {
      toast(error.message || 'Не получилось завершить раунд', 'error');
    }
    await refresh();
  }

  function startRound() {
    void busy(body.querySelector('[data-action="play"]'), async () => {
      const session = await api.post('/api/pht/rhythm/start', {});
      if (session.alreadyPlayed) {
        toast(`Сегодня уже сыграно: ${session.result.hits} из ${session.result.total}`, 'info');
        await refresh();
        return;
      }
      const rhythm = body.querySelector('[data-role="rhythm"]');
      const hint = body.querySelector('[data-role="rhythm-hint"]');
      game = { sessionId: session.sessionId, startedAt: session.startedAt, beats: session.beats, taps: [], durationMs: session.durationMs, toleranceMs: session.toleranceMs };
      rhythm.classList.add('is-live');
      const playButton = body.querySelector('[data-action="play"]');
      if (playButton) {
        playButton.disabled = true;
        playButton.innerHTML = '<span>Лови ритм…</span>';
      }
      const tap = (event) => {
        if (!game) return;
        event.preventDefault();
        const elapsed = Date.now() - game.startedAt;
        if (elapsed < 0 || elapsed > game.durationMs + 400) return;
        if (game.taps.length >= 40) return;
        game.taps.push(elapsed);
        rhythm.classList.remove('is-tapped');
        void rhythm.offsetWidth;
        rhythm.classList.add('is-tapped');
        if (navigator.vibrate) navigator.vibrate(8);
      };
      rhythm.addEventListener('pointerdown', tap);
      keyHandler = (event) => {
        if (event.code === 'Space' || event.code === 'Enter') tap(event);
      };
      window.addEventListener('keydown', keyHandler);
      const started = game.startedAt;
      const beats = game.beats;
      const duration = game.durationMs;
      const tick = () => {
        if (!game || disposed) return;
        const elapsed = Date.now() - started;
        const hot = beats.some((beat) => Math.abs(elapsed - beat) <= 180);
        rhythm.classList.toggle('is-hot', hot);
        if (hint) hint.textContent = elapsed < 500 ? 'Приготовься…' : elapsed >= duration - 700 ? 'Последние удары!' : 'Лови ритм!';
        if (elapsed >= duration) {
          void finishRound();
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      tick();
    });
  }

  const queryDuo = new URLSearchParams(location.search).get('duo');
  let incomingDuo = queryDuo;
  if (!incomingDuo) {
    try {
      incomingDuo = localStorage.getItem('parahub.duoCode');
    } catch {
      incomingDuo = null;
    }
  }
  if (incomingDuo) {
    try {
      const result = await api.post('/api/pht/duo/accept', { code: incomingDuo });
      data = result.state;
      metrikaGoal('duo_invite_accepted');
      toast(`Парный пульс с ${result.duo?.partner?.name || 'другом'} начался`, 'ok');
    } catch (error) {
      toast(error.message || 'Приглашение не сработало', 'error');
    }
    try {
      localStorage.removeItem('parahub.duoCode');
    } catch {
      /* ignore */
    }
    try {
      const next = new URL(location.href);
      next.searchParams.delete('duo');
      history.replaceState(null, '', next.pathname + next.search + next.hash);
    } catch {
      /* ignore */
    }
  }
  await refresh(false);
  return () => {
    disposed = true;
    stopGameTimers();
  };
}
