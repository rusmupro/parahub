import { api } from './api.js';
import { refreshMe, rerender, store } from './store.js';
import { closeSheet, el, icon, openSheet, toast } from './ui.js';

export function openAccountMergeSheet({ onMerged = null } = {}) {
  let busy = false;
  const hasPassword = Boolean(store.hasPassword);
  const node = el(`
    <section class="sheet sheet--merge" data-autofocus="off">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('users')} Объединить аккаунты</h2>
        <p class="sheet__sub">Если вы входили разными способами и получилось два аккаунта PARAHUB, перенесите всё в один.</p>
      </header>
      <div class="sheet__body">
        <div class="merge-step">
          <span class="merge-step__num">1</span>
          <div>
            <h3>Этот аккаунт — основной</h3>
            <p>Он останется: его анкета, способы входа и основное видео. Получите код и введите его в другом аккаунте.</p>
            <button class="btn" type="button" data-action="make-code">${icon('sparkles')} Получить код</button>
            <div class="merge-code" data-role="code-result" hidden>
              <code data-role="code"></code>
              <button class="link" type="button" data-action="copy-code">${icon('share')} Копировать код</button>
              <p class="form-note">Код действует 15 минут и сработает только один раз.</p>
            </div>
          </div>
        </div>

        <div class="merge-divider"><span>или</span></div>

        <form class="merge-step" data-role="merge-form">
          <span class="merge-step__num">2</span>
          <div>
            <h3>Этот аккаунт — дубликат</h3>
            <p>Введите код из основного аккаунта. После объединения этот аккаунт будет удалён, а его видео, переписки и подписка перейдут в основной.</p>
            ${hasPassword
              ? `<p class="merge-warning">Аккаунт с входом по e-mail и паролю нельзя присоединить как дубликат. Получите код на шаге 1 и введите его в другом аккаунте.</p>`
              : ''}
            <label class="field">
              <span>Код из основного аккаунта</span>
              <input class="input" name="code" placeholder="PH-XXXXX-XXXXX" autocomplete="off" spellcheck="false" required ${hasPassword ? 'disabled' : ''} />
            </label>
            <div class="form-error" data-role="error" hidden></div>
            <button class="btn" type="submit" ${hasPassword ? 'disabled' : ''}>${icon('users')} Объединить аккаунты</button>
          </div>
        </form>

        <p class="paywall-note merge-note">Объединение необратимо. Если передумали — просто закройте окно, данные останутся как были.</p>
      </div>
    </section>`);
  openSheet(node);

  const makeBtn = node.querySelector('[data-action="make-code"]');
  const codeBox = node.querySelector('[data-role="code-result"]');
  const codeEl = node.querySelector('[data-role="code"]');
  const copyBtn = node.querySelector('[data-action="copy-code"]');
  const form = node.querySelector('[data-role="merge-form"]');
  const input = form.querySelector('input[name="code"]');
  const errorEl = form.querySelector('[data-role="error"]');

  makeBtn.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    makeBtn.disabled = true;
    makeBtn.textContent = 'Создаём код…';
    try {
      const result = await api.post('/api/account/merge-code', {});
      codeEl.textContent = result.code;
      codeBox.hidden = false;
      makeBtn.hidden = true;
      toast('Код объединения создан', 'ok', 2600);
    } catch (error) {
      toast(error.message || 'Не удалось создать код', 'error', 4000);
      makeBtn.disabled = false;
      makeBtn.innerHTML = `${icon('sparkles')} Получить код`;
    } finally {
      busy = false;
    }
  });

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codeEl.textContent || '');
      toast('Код скопирован', 'ok', 2200);
    } catch {
      toast('Выделите код и скопируйте вручную', 'warn', 3200);
    }
  });

  input.addEventListener('input', () => {
    errorEl.hidden = true;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || hasPassword) return;
    const code = input.value.trim();
    if (!code) {
      errorEl.textContent = 'Введите код объединения';
      errorEl.hidden = false;
      input.focus();
      return;
    }
    if (!window.confirm('Объединить этот аккаунт с основным? Дубликат будет удалён, действие необратимо.')) return;
    busy = true;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Объединяем…';
    errorEl.hidden = true;
    try {
      await api.post('/api/account/merge', { code });
      await refreshMe();
      closeSheet();
      toast('Аккаунты объединены — теперь это одна анкета', 'ok', 4200);
      rerender();
      onMerged?.();
    } catch (error) {
      busy = false;
      submit.disabled = false;
      submit.innerHTML = `${icon('users')} Объединить аккаунты`;
      errorEl.textContent = error.message || 'Не удалось объединить аккаунты';
      errorEl.hidden = false;
    }
  });
}
