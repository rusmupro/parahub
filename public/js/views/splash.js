import { el } from '../ui.js';

/**
 * Branded launch animation: the double-heart mark pops in, then the
 * promo wordmark settles. Plays on every page load, skippable by tap.
 */
export function playSplash({ duration = 2400 } = {}) {
  return new Promise((resolve) => {
    const phone = document.getElementById('phone');
    if (!phone) {
      resolve();
      return;
    }

    const node = el(`
      <div class="splash" role="img" aria-label="PARAHUB — видео-знакомства">
        <div class="splash__glow" aria-hidden="true"></div>
        <div class="splash__brand">
          <img class="splash__logo" src="/img/logo.svg" alt="PARAHUB" />
        </div>
        <p class="splash__tag">видео-знакомства</p>
        <p class="splash__line">Живые люди. До 10 секунд. Без анкет.</p>
        <span class="splash__hint">нажмите, чтобы пропустить</span>
      </div>
    `);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      node.classList.add('is-leaving');
      setTimeout(() => {
        node.remove();
        resolve();
      }, 320);
    };

    node.addEventListener('click', finish);
    phone.append(node);
    setTimeout(finish, duration);
  });
}
