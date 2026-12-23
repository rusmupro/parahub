import { api } from '../api.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { esc, icon, toast } from '../ui.js';
import { openAuth } from './auth.js';

const money = new Intl.NumberFormat('ru-RU');
const when = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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

function frameIcon() {
  return `<span class="pht-token pht-token--small">${icon('pulse')}</span>`;
}

function rewardChip(amount) {
  return `<span class="pht-reward">+${n(amount)} PHT</span>`;
}

function questCard(quest, data) {
  const pct = Math.round((quest.progress / quest.target) * 100);
  let action = '';
  if (quest.claimed) {
    action = `<span class="pht-claim pht-claim--done">${icon('check')} Получено +${n(quest.reward)} PHT</span>`;
  } else if (quest.ready) {
    action = `<button class="pht-btn pht-btn--claim" type="button" data-claim="${esc(quest.id)}">Забрать ${rewardChip(quest.reward)}</button>`;
  } else if (quest.id === 'watch') {
    action = `<button class="pht-btn" type="button" data-go="/feed">${icon('play')} Смотреть ленту</button>`;
  } else if (quest.id === 'video') {
    action = `<button class="pht-btn" type="button" data-go="/me">${icon('camera')} Записать видео</button>`;
  }
  const questionBlock =
    quest.id === 'question' && !quest.claimed
      ? `<div class="pht-answer">
          <textarea class="pht-answer__field" data-answer-field rows="2" maxlength="280" placeholder="Напиши пару строк…">${esc(data.question.answer || '')}</textarea>
          <button class="pht-btn pht-btn--claim" type="button" data-answer-submit>
            ${data.question.answer ? 'Сохранить и забрать +10 PHT' : 'Ответить и получить +10 PHT'}
          </button>
        </div>`
      : quest.id === 'question' && data.question.answer
        ? `<p class="pht-answer__saved">${icon('check')} ${esc(data.question.answer)}</p>`
        : '';
  return `
    <article class="pht-quest${quest.ready ? ' is-ready' : ''}${quest.claimed ? ' is-claimed' : ''}">
      <div class="pht-quest__top">
        <div>
          <h3>${esc(quest.title)}</h3>
          <p>${esc(quest.description)}</p>
        </div>
        ${rewardChip(quest.reward)}
      </div>
      <div class="pht-progress"><i style="width:${quest.claimed ? 100 : pct}%"></i></div>
      <div class="pht-quest__meta">
        <span>${quest.claimed ? 'Выполнено' : `${quest.progress} из ${quest.target}`}</span>
        ${action}
      </div>
      ${questionBlock}
    </article>`;
}

function cosmeticCard(item, balance) {
  let button = '';
  if (!item.owned) {
    if (item.rewardOnly) {
      button = '<span class="pht-claim pht-claim--done">За серию 7 дней</span>';
    } else if (balance < item.price) {
      button = `<span class="pht-claim pht-claim--muted">Нужно ещё ${n(item.price - balance)} PHT</span>`;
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
      <div class="pht-cosmetic__preview">${icon(item.id === 'badge_heart' ? 'heart' : item.slot === 'badge' ? 'sparkles' : item.slot === 'frame' ? 'heart' : 'star')}</div>
      <div class="pht-cosmetic__body">
        <h3>${esc(item.title)}</h3>
        <p>${esc(item.description)}</p>
        <div class="pht-cosmetic__foot">
          <span class="pht-cosmetic__price">${item.rewardOnly ? 'Награда' : `${n(item.price)} PHT`}</span>
          ${item.active ? '<span class="pht-active-tag">Активно</span>' : ''}
          ${button}
        </div>
      </div>
    </article>`;
}

function ledgerRows(rows) {
  if (!rows.length) return '<p class="pht-muted">Пока пусто — начни с заданий дня.</p>';
  return `<div class="pht-ledger__rows">${rows
    .map(
      (row) => `
      <div class="pht-ledger__row">
        <div><b>${esc(row.note || 'Операция PHT')}</b><span>${esc(when.format(new Date(row.createdAt)))}</span></div>
        <strong class="${row.amount > 0 ? 'is-plus' : 'is-minus'}">${row.amount > 0 ? '+' : ''}${n(row.amount)}</strong>
      </div>`,
    )
    .join('')}</div>`;
}

export async function renderPulse(root) {
  root.innerHTML = `
    <section class="screen screen--pulse">
      <header class="hdr">
        <h1>Пульс <span class="pht-hdr-mark">PARAHUB</span></h1>
        <div class="hdr__spacer"></div>
        <span class="pht-chip" data-role="pht-header-balance">${icon('pulse')} <b>—</b> PHT</span>
      </header>
      <div class="scroll pht-scroll" id="pulse-body"><div class="skeleton" style="height:260px"></div></div>
    </section>`;

  const body = root.querySelector('#pulse-body');
  if (!store.me) {
    body.innerHTML = `
      <div class="empty">
        <span class="empty__icon">${icon('pulse')}</span>
        <h3>Пульс PARAHUB</h3>
        <p>Войдите, чтобы копить PHT за просмотры, вопросы и видео, а затем тратить их на бусты и косметику.</p>
        <button class="btn" data-action="login" style="max-width:230px;margin-top:8px">Войти</button>
      </div>`;
    body.querySelector('[data-action="login"]').addEventListener('click', () => openAuth({ hint: 'Войдите, чтобы открыть Пульс PARAHUB.', onSuccess: () => renderPulse(root) }));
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
    body.innerHTML = `
      <section class="pht-hero">
        <div class="pht-hero__top">
          <div>
            <span class="pht-kicker">Твой баланс</span>
            <div class="pht-balance"><span class="pht-token">${icon('pulse')}</span><b>${n(data.balance)}</b><small>PHT</small></div>
            <p class="pht-hero__note">${esc(data.note)}</p>
          </div>
          <div class="pht-streak${streak.current >= 7 ? ' is-hot' : ''}">
            <b>${n(streak.current)}</b><span>${streak.current === 1 ? 'день подряд' : streak.current > 1 && streak.current < 5 ? 'дня подряд' : 'дней подряд'}</span>
          </div>
        </div>
        <div class="pht-week" aria-label="Серия ${streak.current} дней">
          ${Array.from({ length: 7 }, (_, index) => `<span class="${index < progress ? 'is-done' : ''}${index === 6 ? ' is-chest' : ''}">${index === 6 ? icon('star') : icon('heart')}</span>`).join('')}
        </div>
        <div class="pht-streak__caption">
          <span>${streak.current ? `До сундука ${Math.max(0, 7 - progress)} дн.` : 'Начни серию сегодня'}</span>
          <span>${icon('star')} +${streak.chestReward} PHT за 7 дней</span>
        </div>
        <button class="pht-charge${data.daily.charged ? ' is-done' : ''}" type="button" data-action="charge"${data.daily.charged ? ' disabled' : ''}>
          ${data.daily.charged ? `${icon('check')} Пульс дня заряжен` : `${icon('pulse')} Зарядить пульс дня · +5 PHT`}
        </button>
        ${activeBoost ? `<p class="pht-boost-active">${icon('sparkles')} Анкета в топе ещё ${until(data.boostUntil)}</p>` : ''}
      </section>

      <div class="pht-section-title"><h2>Задания дня</h2><span>сброс в 00:00 МСК</span></div>
      <div class="pht-quests">
        ${q.filter((quest) => quest.id !== 'daily').map((quest) => questCard(quest, data)).join('')}
      </div>

      <section class="pht-game">
        <div class="pht-game__head">
          <div>
            <span class="pht-kicker">Мини-игра</span>
            <h2>Ритм PHT</h2>
            <p>Поймай восемь ударов сердца. Нажимай на круг, когда он вспыхивает.</p>
          </div>
          <span class="pht-reward">до +${data.rhythm.maxReward} PHT</span>
        </div>
        <div class="pht-rhythm${game ? ' is-live' : ''}" data-role="rhythm" role="button" tabindex="0" aria-label="Ловить ритм">
          <div class="pht-rhythm__ring"></div>
          <div class="pht-rhythm__heart">${icon('heart')}</div>
          <span class="pht-rhythm__hint" data-role="rhythm-hint">${game ? 'Приготовься…' : gameDone ? `Поймано ${data.rhythm.hits} из ${data.rhythm.total} · +${data.rhythm.reward} PHT` : 'Нажми «Играть»'}</span>
        </div>
        ${gameDone ? `<p class="pht-muted pht-rhythm__done">${icon('check')} Сегодняшний раунд пройден. Возвращайся завтра за новым ритмом.</p>` : `<button class="pht-btn pht-btn--wide" type="button" data-action="play"${game ? ' disabled' : ''}>${icon('play')} ${game ? 'Лови ритм…' : 'Играть'}</button>`}
      </section>

      <section class="pht-bonus">
        <div class="pht-bonus__icon">${icon('users')}</div>
        <div>
          <h3>${esc(data.bonus.referral.title)} <span class="pht-reward">+${data.bonus.referral.reward} PHT</span></h3>
          <p>${esc(data.bonus.referral.description)}</p>
        </div>
        <button class="pht-btn" type="button" data-go="/me">Пригласить</button>
      </section>

      <div class="pht-section-title"><h2>Магазин PHT</h2><span>внутренние баллы</span></div>
      <p class="pht-shop-note">PHT нельзя купить, передать другому человеку или обменять на деньги. Бусты поднимают анкету в ленте после модерации.</p>

      <section class="pht-shop-block">
        <h3 class="pht-subtitle">${icon('sparkles')} Поднять анкету</h3>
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
        <h3 class="pht-subtitle">${icon('heart')} Второй шанс</h3>
        ${
          data.shop.secondChance.available
            ? `<div class="pht-second">
                <div><b>Вернуть анкету</b><p>Ты пропустил(а): ${esc(data.shop.secondChance.target.name)}, ${esc(data.shop.secondChance.target.age)}</p></div>
                <button class="pht-btn pht-btn--claim" type="button" data-action="second-chance"${data.balance < data.shop.secondChance.price ? ' disabled' : ''}>${icon('refresh')} ${data.shop.secondChance.price} PHT</button>
              </div>`
            : '<p class="pht-muted">Пока нет пропущенных анкет.</p>'
        }
      </section>

      <section class="pht-shop-block">
        <h3 class="pht-subtitle">${icon('star')} Косметика для анкеты</h3>
        <div class="pht-cosmetics">
          ${data.shop.cosmetics.map((item) => cosmeticCard(item, data.balance)).join('')}
        </div>
      </section>

      <section class="pht-gifts-received">
        <div class="pht-section-title"><h2>Подарки</h2><span>от других пользователей</span></div>
        ${
          data.gifts.received.length
            ? `<div class="pht-gift-row">${data.gifts.received
                .map((gift) => `<div class="pht-gift-chip"><span>${icon(gift.gift?.id || 'heart')}</span><b>${esc(gift.gift?.title || 'Подарок')}</b><small>от ${esc(gift.giverName)}</small></div>`)
                .join('')}</div>`
            : `<p class="pht-muted">Пока никто не дарил подарков. Открывай анкету человека и жми «Подарить» — это приятно и стоит PHT.</p>`
        }
      </section>

      <details class="pht-ledger">
        <summary>История PHT <span>${data.ledger.length} операций</span></summary>
        ${ledgerRows(data.ledger)}
      </details>
      <p class="pht-fine">PHT — внутренние баллы PARAHUB. Не криптовалюта, не деньги и не инвестиция. Баланс не передаётся другим пользователям и не выводится.</p>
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
  }

  async function finishRound(session) {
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
        playButton.innerHTML = `${icon('play')} Лови ритм…`;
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

  await refresh(false);
  return () => {
    disposed = true;
    stopGameTimers();
  };
}
