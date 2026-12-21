import { api } from '../api.js';
import { isPremium, refreshMe, rerender, store } from '../store.js';
import { closeSheet, el, esc, fmtPrice, icon, openSheet, plural, toast } from '../ui.js';

const REASONS = {
  messages: {
    title: 'Сообщения — в PARAHUB+',
    sub: 'Лента и лайки остаются бесплатными. Подписка открывает переписку.',
  },
  likes: {
    title: 'Узнайте, кто вас лайкнул',
    sub: 'Список тех, кому вы понравились — часть подписки PARAHUB+.',
  },
  generic: {
    title: 'PARAHUB+',
    sub: 'Сообщения без ограничений и все суперсилы сервиса.',
  },
};

export function openPaywall({ reason = 'messages', onSuccess = null } = {}) {
  if (isPremium()) {
    toast('PARAHUB+ уже активен', 'ok');
    onSuccess?.();
    return;
  }

  const copy = REASONS[reason] || REASONS.generic;
  const plans = store.plans.length ? store.plans : [];
  let selectedId = plans.find((plan) => plan.id === 'month')?.id || plans[0]?.id;
  let busy = false;

  const node = el(`
    <section class="sheet sheet--paywall" data-autofocus="off">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('crown')} ${esc(copy.title)}</h2>
        <p class="sheet__sub">${esc(copy.sub)}</p>
      </header>
      <div class="sheet__body">
        <div class="paywall-hero">
          <span class="paywall-hero__crown">${icon('sparkles')}</span>
          <div>
            <b>Пишите первым, отвечайте, знакомьтесь</b>
            <span>Отмена в один клик · демо-оплата без списаний</span>
          </div>
        </div>
        <ul class="perks">
          ${['Неограниченные сообщения и ответы', 'Видно, кто вас лайкнул', 'Приоритет в ленте и бейдж PARAHUB+']
            .map((perk) => `<li>${icon('check')}${esc(perk)}</li>`)
            .join('')}
        </ul>
        <div class="plans" role="radiogroup" aria-label="Тариф">
          ${plans
            .map(
              (plan) => `
            <button class="plan" type="button" role="radio" data-plan="${esc(plan.id)}" aria-checked="false">
              <span class="plan__radio" aria-hidden="true"></span>
              <span class="plan__main">
                <span class="plan__title">${esc(plan.title)}${plan.badge ? `<span class="plan__badge">${esc(plan.badge)}</span>` : ''}</span>
                <span class="plan__perks">${esc(plan.days)} ${plural(plan.days, 'день', 'дня', 'дней')} доступа</span>
              </span>
              <span class="plan__price">
                <b>${fmtPrice(plan.price)}</b>
                ${plan.oldPrice ? `<s>${fmtPrice(plan.oldPrice)}</s>` : ''}
              </span>
            </button>`,
            )
            .join('')}
        </div>
        <p class="paywall-note" style="margin-top:14px">
          Или получите ещё неделю бесплатно: пригласите друга по своей ссылке из анкеты —
          бонус начислится, когда друг зарегистрируется, добавит видео и заполнит «О себе».
        </p>
      </div>
      <div class="sheet__foot">
        <button class="btn" data-action="pay" type="button">
          ${icon('lock')} Оплатить <span data-role="amount"></span>
        </button>
        <p class="paywall-note">Демо-режим: платёж имитируется, деньги не списываются. Подписку можно отменить в профиле.</p>
        <p class="paywall-note">
          Нажимая «Оплатить», вы принимаете <a href="/legal/offer" target="_blank" rel="noopener">Пользовательское соглашение (публичную оферту)</a>.
          Отдельные согласия на обработку данных получены при регистрации.
        </p>
      </div>
    </section>
  `);

  openSheet(node);

  const amountNode = node.querySelector('[data-role="amount"]');
  const payBtn = node.querySelector('[data-action="pay"]');
  const planNodes = [...node.querySelectorAll('.plan')];

  function selectPlan(id) {
    selectedId = id;
    for (const planNode of planNodes) {
      const active = planNode.dataset.plan === id;
      planNode.classList.toggle('is-selected', active);
      planNode.setAttribute('aria-checked', String(active));
    }
    const plan = plans.find((item) => item.id === id);
    amountNode.textContent = plan ? `${fmtPrice(plan.price)} · ${plan.title.toLowerCase()}` : '';
  }

  planNodes.forEach((planNode) => planNode.addEventListener('click', () => selectPlan(planNode.dataset.plan)));
  if (selectedId) selectPlan(selectedId);

  payBtn.addEventListener('click', async () => {
    if (busy || !selectedId) return;
    busy = true;
    payBtn.disabled = true;
    payBtn.innerHTML = 'Оплачиваем…';

    // A tiny delay makes the demo checkout feel like a real payment round-trip.
    await new Promise((resolve) => setTimeout(resolve, 900));

    try {
      const result = await api.post('/api/billing/checkout', { planId: selectedId });
      await refreshMe();
      showSuccess(node, result, onSuccess);
    } catch (error) {
      busy = false;
      payBtn.disabled = false;
      payBtn.innerHTML = `${icon('lock')} Оплатить`;
      selectPlan(selectedId);
      toast(error.message || 'Не удалось оплатить', 'error');
    }
  });
}

function showSuccess(node, result, onSuccess) {
  const sub = result.subscription;
  const until = new Date(sub.expiresAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  node.innerHTML = `
    <div class="sheet__handle"></div>
    <div class="sheet__body">
      <div class="paywall-done">
        <span class="paywall-done__check">${icon('check')}</span>
        <h2 class="sheet__title" style="margin-top:6px">PARAHUB+ активен</h2>
        <p class="sheet__sub" style="margin:0">
          ${esc(sub.planTitle)} · до ${esc(until)} · ${fmtPrice(sub.price)}
        </p>
        <p class="form-note">Чек ${esc(result.receipt?.id || '')} · демо-платёж</p>
        <button class="btn" data-action="done" type="button">${icon('message')} Начать общаться</button>
        <button class="link" data-action="close" type="button">Позже</button>
      </div>
    </div>
  `;
  node.querySelector('[data-action="done"]').addEventListener('click', () => {
    closeSheet();
    toast('Сообщения открыты', 'ok');
    rerender();
    onSuccess?.();
  });
  node.querySelector('[data-action="close"]').addEventListener('click', () => {
    closeSheet();
    rerender();
  });
}
