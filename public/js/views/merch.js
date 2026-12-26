import { api } from '../api.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { closeSheet, el, esc, icon, openSheet, toast } from '../ui.js';
import { openAuth } from './auth.js';
import { metrikaGoal } from '../metrika.js';

const rub = (value) => new Intl.NumberFormat('ru-RU').format(value);

function statusLabel(order) {
  if (order.status === 'canceled') return 'Отменено';
  if (order.paymentMethod === 'prh') return 'Оплачено PRH · ждём запуск';
  return 'Забронировано · оплата при запуске';
}

export async function renderMerch(root) {
  root.innerHTML = `
    <section class="screen screen--merch">
      <header class="hdr">
        <button class="icon-btn" type="button" data-action="back" aria-label="Назад">${icon('back')}</button>
        <h1>Мерч PARAHUB</h1>
      </header>
      <div class="scroll" id="merch-body"><div class="skeleton" style="height:280px"></div></div>
    </section>`;
  root.querySelector('[data-action="back"]').addEventListener('click', () => navigate('/me'));
  const host = root.querySelector('#merch-body');
  let data = null;
  let orders = [];

  async function load() {
    try {
      [data, orders] = await Promise.all([
        api.get('/api/merch'),
        store.me ? api.get('/api/merch/orders').then((result) => result.items || []) : Promise.resolve([]),
      ]);
      paint();
    } catch (error) {
      host.innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Что-то сломалось</h3><p>${esc(error.message || 'Не удалось открыть магазин')}</p></div>`;
    }
  }

  function itemCard(item) {
    return `
      <button class="merch-card" type="button" data-item="${esc(item.id)}" aria-label="${esc(item.title)} — ${rub(item.priceRub)} ₽ или ${item.pricePrh} PRH">
        <span class="merch-card__media"><img src="${esc(item.image)}" alt="${esc(item.title)} с логотипом PARAHUB и наклейкой СКОРО" loading="lazy" width="1080" height="1350" /></span>
        <span class="merch-card__info">
          <span class="merch-card__cat">${esc(item.category)}</span>
          <b class="merch-card__title">${esc(item.title)}</b>
          <span class="merch-card__price"><strong>${rub(item.priceRub)} ₽</strong><em>или ${item.pricePrh} PRH</em></span>
        </span>
      </button>`;
  }

  function orderCard(order) {
    return `
      <article class="merch-order${order.status === 'canceled' ? ' is-canceled' : ''}">
        ${order.image ? `<img src="${esc(order.image)}" alt="" loading="lazy" />` : ''}
        <div class="merch-order__body">
          <span class="merch-order__number">${esc(order.number)}</span>
          <b>${esc(order.title)}</b>
          <small>${esc(order.variant)} · ${esc(statusLabel(order))}</small>
          ${order.cancellable ? `<button class="merch-order__cancel" type="button" data-cancel-order="${esc(order.id)}">Отменить бронь</button>` : ''}
        </div>
      </article>`;
  }

  function paint() {
    const wallet = data.token || {};
    const balance = wallet.balance;
    host.innerHTML = `
      <section class="merch-hero">
        <span class="merch-hero__kicker">${icon('sparkles')} Коллекция 01 · скоро</span>
        <h2>Живое<br /><em>можно носить.</em></h2>
        <p>Десять вещей с логотипом PARAHUB и наклейкой «СКОРО». Придумано для тех, кто выбирает камеру вместо фильтра.</p>
        <div class="merch-wallet">
          ${
            store.me
              ? `<span>Твой баланс <b>${esc(balance ?? 0)} PRH</b></span><small>PRH здесь — имя твоих внутренних баллов PHT. 1 PRH = 1 PHT.</small>`
              : `<button type="button" data-action="login-token">Войти и копить PRH</button><small>Токены PRH — внутренние баллы PARAHUB. Ими можно купить мерч.</small>`
          }
        </div>
        <span class="merch-hero__note">Все позиции скоро · сейчас — предзаказ</span>
      </section>
      <div class="merch-section-head"><h3>Коллекция</h3><span>10 позиций</span></div>
      <div class="merch-grid">${data.items.map(itemCard).join('')}</div>
      ${
        store.me
          ? `<section class="merch-orders">
              <div class="merch-section-head"><h3>Мои брони</h3><span>${orders.length}</span></div>
              ${orders.length ? orders.map(orderCard).join('') : '<p class="merch-orders__empty">Пока пусто. Забронируй вещь за рубли или оплати токенами PRH.</p>'}
            </section>`
          : ''
      }
      <p class="form-note merch-footnote">${esc(data.note)}</p>`;

    host.querySelector('[data-action="login-token"]')?.addEventListener('click', () => openAuth({ onClose: () => load() }));
    host.querySelectorAll('[data-item]').forEach((button) => {
      button.addEventListener('click', () => {
        const item = data.items.find((entry) => entry.id === button.dataset.item);
        if (item) openProduct(item);
      });
    });
    host.querySelectorAll('[data-cancel-order]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!window.confirm('Отменить бронь?')) return;
        button.disabled = true;
        try {
          const result = await api.delete(`/api/merch/orders/${encodeURIComponent(button.dataset.cancelOrder)}`);
          toast(result.refunded ? `Возвращено ${result.refunded} PRH` : 'Бронь отменена', 'ok');
          metrikaGoal('merch_order_cancel', { refundedPrh: result.refunded || 0 });
          await load();
        } catch (error) {
          button.disabled = false;
          toast(error.message || 'Не получилось отменить бронь', 'error');
        }
      });
    });
    metrikaGoal('merch_open', { items: data.items.length });
  }

  function openProduct(item) {
    const wallet = data.token || {};
    const balance = Number(wallet.balance);
    const affordable = Number.isFinite(balance) && balance >= item.pricePrh;
    const sheet = el(`
      <section class="sheet merch-sheet">
        <div class="sheet__handle"></div>
        <div class="sheet__body">
          <div class="merch-sheet__art"><img src="${esc(item.image)}" alt="${esc(item.title)} с логотипом PARAHUB" /><span>СКОРО</span></div>
          <span class="merch-sheet__cat">${esc(item.category)} · коллекция 01</span>
          <h2 class="merch-sheet__title">${esc(item.title)}</h2>
          <p class="merch-sheet__desc">${esc(item.description)}</p>
          <dl class="merch-sheet__specs">
            <div><dt>Материал</dt><dd>${esc(item.material)}</dd></div>
            <div><dt>Цвет</dt><dd>${esc(item.color)}</dd></div>
          </dl>
          <label class="field"><span>Вариант</span><select class="input" name="variant">${item.variants.map((variant) => `<option value="${esc(variant)}">${esc(variant)}</option>`).join('')}</select></label>
          <div class="merch-pay">
            <button class="merch-pay__btn merch-pay__btn--rub" type="button" data-pay="rub">
              <span>Предзаказ</span><b>${rub(item.priceRub)} ₽</b><small>Бронь без списания · оплата при запуске</small>
            </button>
            <button class="merch-pay__btn merch-pay__btn--prh" type="button" data-pay="prh" ${!store.me || !affordable ? 'disabled' : ''}>
              <span>Оплатить токенами</span><b>${item.pricePrh} PRH</b><small>${
                !store.me
                  ? 'Войти, чтобы платить PRH'
                  : affordable
                    ? `Списать с баланса · останется ${balance - item.pricePrh} PRH`
                    : `Не хватает ${item.pricePrh - (Number.isFinite(balance) ? balance : 0)} PRH`
              }</small>
            </button>
          </div>
          <p class="merch-sheet__note">PRH — внутренние баллы PARAHUB (1 PRH = 1 PHT), не криптовалюта и не деньги. Токены списываются сразу; бронь можно отменить и вернуть PRH до запуска коллекции. Рублёвый предзаказ сейчас ничего не списывает.</p>
        </div>
      </section>`);
    openSheet(sheet);

    const submit = async (paymentMethod, button) => {
      if (!store.me) {
        closeSheet();
        openAuth({ onClose: () => load() });
        return;
      }
      const variant = sheet.querySelector('select[name="variant"]').value;
      sheet.querySelectorAll('[data-pay]').forEach((entry) => {
        entry.disabled = true;
      });
      try {
        const result = await api.post('/api/merch/orders', { itemId: item.id, variant, paymentMethod });
        if (result.token) data.token = result.token;
        metrikaGoal('merch_order_created', { item: item.id, payment: paymentMethod });
        closeSheet();
        toast(result.message || 'Готово', 'ok');
        await load();
      } catch (error) {
        toast(error.message || 'Не получилось оформить бронь', 'error');
        sheet.querySelector('[data-pay="rub"]').disabled = false;
        sheet.querySelector('[data-pay="prh"]').disabled = !store.me || !affordable;
        button.disabled = false;
      }
    };

    sheet.querySelector('[data-pay="rub"]').addEventListener('click', (event) => submit('rub', event.currentTarget));
    sheet.querySelector('[data-pay="prh"]').addEventListener('click', (event) => submit('prh', event.currentTarget));
  }

  await load();
}
