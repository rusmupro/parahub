import { api, uploadVideo } from '../api.js';
import { directSalesEnabled, isPremium, refreshMe, rerender, resetStore, store } from '../store.js';
import { navigate } from '../router.js';
import {
  avatar,
  closeSheet,
  el,
  esc,
  fmtCount,
  fmtPrice,
  icon,
  openSheet,
  plural,
  toast,
} from '../ui.js';
import { openAuth } from './auth.js';
import { openPaywall, openPromoCode } from './paywall.js';
import { showIntro } from './intro.js';
import { openShareSheet } from '../share.js';
import { openAccountMergeSheet } from '../accountMerge.js';
import { openPhoneCamera, planPortraitRecording } from '../camera.js';
import { presenceHtml } from '../presence.js';
import { sharedInterests } from '../compatibility.js';
import { mountPushSettings, pushSettingsMarkup } from '../push.js';
import { mountOnboarding, onboardingCard } from '../onboarding.js';
import { metrikaGoal } from '../metrika.js';
import { languageSelectHtml } from '../i18n.js';
import { DIRECTOR_MODES, directorMode, defaultDirectorMode, directorPromptIndex } from '../recorderDirector.js';

const PHT_GIFTS = [
  { id: 'heart', title: 'Сердце', price: 30, mark: 'С' },
  { id: 'sparkles', title: 'Искры', price: 50, mark: 'И' },
  { id: 'star', title: 'Звезда', price: 80, mark: 'З' },
  { id: 'crown', title: 'Корона', price: 120, mark: 'К' },
];

const PHT_COVERS = {
  first_beat: '№ 01 · Первый удар',
  three_day_streak: '№ 02 · Три дня',
  week_of_pulse: '№ 03 · Неделя на пульсе',
  perfect_rhythm: '№ 04 · Идеальный ритм',
  author_of_issue: '№ 05 · Автор выпуска',
  first_invite: '№ 06 · Пригласил своего',
  duo_pulse: '№ 07 · Двойной пульс',
};

export async function renderMe(root) {
  if (!store.me) {
    root.innerHTML = `
      <section class="screen screen--profile">
        <header class="hdr"><h1>Анкета</h1></header>
        <div class="scroll">
          <div class="empty empty--soft">
            <span class="empty__icon">${icon('user')}</span>
            <h3>Вход в анкету</h3>
            <p>Войдите или создайте аккаунт — анкета откроется сразу после входа.</p>
          </div>
        </div>
      </section>`;
    if (!document.querySelector('.sheet--auth')) {
      openAuth({
        hint: 'Войдите или создайте аккаунт — анкета откроется сразу после входа.',
        onClose: () => {
          if (!store.me) navigate('/feed');
        },
      });
    }
    return;
  }

  root.innerHTML = `
    <section class="screen screen--profile">
      <header class="hdr">
        <h1>Моя анкета</h1>
        <div class="hdr__spacer"></div>
        <button class="icon-btn" type="button" data-action="logout" aria-label="Выйти">${icon('logout')}</button>
      </header>
      <div class="scroll"><div class="skeleton" style="height:120px;margin-bottom:12px"></div><div class="skeleton" style="height:90px;margin-bottom:12px"></div><div class="skeleton" style="height:220px"></div></div>
    </section>`;

  let me;
  let video = null;
  try {
    const payload = await refreshMe();
    me = payload.user;
    video = (await api.get('/api/me/video')).video;
  } catch (error) {
    root.innerHTML = `<section class="screen screen--profile"><div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Ошибка</h3><p>${esc(error.message)}</p></div></section>`;
    return;
  }

  const sub = store.subscription;
  const stats = store.stats || { likesReceived: 0, likesGiven: 0, views: 0 };
  const interests = me.interests || [];
  const salesEnabled = directSalesEnabled();

  root.innerHTML = `
    <section class="screen screen--profile">
      <header class="hdr">
        <h1>Моя анкета</h1>
        <div class="hdr__spacer"></div>
        ${sub?.active ? `<span class="badge-plus">${icon('crown')}PARAHUB+</span>` : ''}
        <button class="icon-btn" type="button" data-action="logout" aria-label="Выйти">${icon('logout')}</button>
      </header>
      <div class="scroll">
        ${onboardingCard()}
        <div class="profile-hero">
          ${avatar(me, { size: 96, plus: Boolean(sub?.active) })}
          <span class="profile-hero__bubble" aria-hidden="true">это ты!</span>
          <h2>${esc(me.name)}, ${esc(me.age)}</h2>
          <p>${esc(me.city)} · ${esc(me.job || 'Работа не указана')}</p>
          <div class="chips">
            ${interests.map((interest) => `<span class="chip">${esc(interest)}</span>`).join('')}
          </div>
        </div>
        <a class="merch-entry" href="#/merch">
          <span class="merch-entry__icon">${icon('sparkles')}</span>
          <span class="merch-entry__copy"><b>Мерч PARAHUB</b><small>10 вещей с логотипом · скоро</small></span>
          <span class="merch-entry__arrow">→</span>
        </a>
        ${me.moderationStatus === 'pending'
          ? `<div class="profile-moderation profile-moderation--pending"><b>Анкета на проверке.</b> Она появится в ленте после одобрения владельцем.</div>`
          : ''}
        ${me.moderationStatus === 'rejected'
          ? `<div class="profile-moderation profile-moderation--rejected"><b>Анкета снята с публикации.</b> Если это ошибка — <a href="https://t.me/parahub_app?start=report" target="_blank" rel="noopener">напишите в поддержку</a>.</div>`
          : ''}
        ${me.isAdmin
          ? `<a class="profile-admin-link" href="#/admin">${icon('sliders')} Открыть админку PARAHUB</a>`
          : ''}

        <div class="stats">
          <div class="stat"><b>${fmtCount(stats.likesReceived)}</b><span>лайков вам</span></div>
          <div class="stat"><b>${fmtCount(stats.views)}</b><span>просмотров</span></div>
          <div class="stat"><b>${fmtCount(stats.likesGiven)}</b><span>ваших лайков</span></div>
        </div>

        ${inviteProgressCard(store.invitedBy, store.profile)}
        ${subscriptionCard(sub)}
        ${referralCard(store.referral)}
        ${loginMethodsCard(store.identities, store.hasPassword)}
        ${pushSettingsMarkup()}

        <div class="block">
          <div class="block__head">
            <h3>Видео-визитка</h3>
            <span class="pill">9:16 · 10 сек · камера</span>
          </div>
          <div data-role="video"></div>
          <div class="video-actions">
            <button class="btn" type="button" data-action="record">${icon('camera')} ${video ? 'Перезаписать видео' : 'Записать видео'}</button>
            ${video ? `<button class="icon-btn" type="button" data-action="delete-video" aria-label="Удалить видео" style="width:50px;height:50px">${icon('trash')}</button>` : ''}
          </div>
          <p class="form-note" style="text-align:left;margin-top:8px">
            Запись только с камеры, без загрузки файлов — в PARAHUB попадают только реальные видео.
            Видео видят все: лента открыта без регистрации.
          </p>
        </div>

        <div class="block">
          <div class="block__head"><h3>О себе</h3></div>
          <form data-role="edit">
            <div class="field profile-language">
              <span>Язык интерфейса</span>
              ${languageSelectHtml()}
            </div>
            <label class="profile-visibility">
              <input type="checkbox" name="showInReels" ${me.showInReels !== false ? 'checked' : ''} />
              <span>
                <b>Показывать видео на главной</b>
                <small>Видео видят все: лента открыта без регистрации.</small>
              </span>
            </label>
            <div class="form-row">
              <label class="field"><span>Имя</span><input class="input" name="name" value="${esc(me.name)}" required /></label>
              <label class="field"><span>Возраст</span><input class="input" name="age" type="number" min="18" max="99" value="${esc(me.age)}" required /></label>
            </div>
            <label class="field"><span>Город</span><input class="input" name="city" value="${esc(me.city || '')}" required /></label>
            <label class="field"><span>Работа</span><input class="input" name="job" value="${esc(me.job || '')}" placeholder="Кем вы работаете" /></label>
            <label class="field"><span>Зачем ты в PARAHUB?</span>
              <select class="input" name="purpose">
                <option value="dating"${(me.purpose || 'dating') === 'dating' ? ' selected' : ''}>Найти любовь и общение</option>
                <option value="business"${me.purpose === 'business' ? ' selected' : ''}>Показать своё дело, навык или талант</option>
                <option value="both"${me.purpose === 'both' ? ' selected' : ''}>И то и другое</option>
              </select>
            </label>
            <details class="showcase-fields"${me.purpose && me.purpose !== 'dating' ? ' open' : ''}>
              <summary>Витрина: рассказать о деле</summary>
              <p class="form-note" style="text-align:left;margin:0 0 10px">Эти поля появятся в режиме «Витрина». Не обещайте результатов и не делитесь личными данными — только о деле, навыке или творчестве.</p>
              <label class="field"><span>Коротко: твоё дело или навык</span><input class="input" name="businessTitle" maxlength="80" value="${esc(me.businessTitle || '')}" placeholder="Например: дизайн интерьеров, репетитор по физике" /></label>
              <label class="field"><span>О деле, услуге или таланте</span><textarea class="textarea" name="businessAbout" maxlength="300" placeholder="Что ты умеешь, для кого и как с тобой связаться">${esc(me.businessAbout || '')}</textarea></label>
              <label class="field"><span>Категория витрины</span>
                <select class="input" name="businessCategory">
                  <option value="">Без категории</option>
                  ${(store.showcaseCategories || []).map((cat) => `<option value="${esc(cat.id)}"${me.businessCategory === cat.id ? ' selected' : ''}>${esc(cat.label)}</option>`).join('')}
                </select>
              </label>
              <label class="field"><span>Ссылка на дело или портфолио (https://)</span><input class="input" name="businessLink" maxlength="250" value="${esc(me.businessLink || '')}" placeholder="https://…" /></label>
            </details>
            <label class="field"><span>О себе</span><textarea class="textarea" name="bio" maxlength="300">${esc(me.bio || '')}</textarea></label>
            <label class="field"><span>Интересы (через запятую)</span><input class="input" name="interests" value="${esc(interests.join(', '))}" placeholder="горы, музыка, кофе" /></label>
            <div class="form-error" data-role="error" hidden></div>
            <button class="btn" type="submit">Сохранить</button>
            <button class="link" type="button" data-action="rules" style="display:block;margin:12px auto 0;font-size:12px">${salesEnabled ? 'Тур по PARAHUB и тарифы' : 'Тур по PARAHUB'}</button>
            <p class="form-note" style="margin-top:10px"><a href="https://t.me/parahub_app" target="_blank" rel="noopener"><b>Удобнее в Telegram?</b> Открыть бота @parahub_app</a></p>
            <p class="form-note" style="margin-top:10px"><a href="https://t.me/parahub_app?start=report" target="_blank" rel="noopener">Что-то не работает? Написать в поддержку в Telegram</a></p>
            <p class="form-note legal-links">
              <a href="/legal/offer" target="_blank" rel="noopener">Публичная оферта</a>
              · <a href="/legal/privacy" target="_blank" rel="noopener">Политика ПД</a>
              · <a href="/legal/consent" target="_blank" rel="noopener">Согласие на обработку</a>
              · <a href="/legal/distribution" target="_blank" rel="noopener">Согласие на распространение</a>
            </p>
          </form>
        </div>
      </div>
    </section>
  `;

  const videoHost = root.querySelector('[data-role="video"]');

  renderVideoPreview(videoHost, video);
  void mountPushSettings(root);
  mountOnboarding(root);

  root.querySelector('[data-action="logout"]').addEventListener('click', async () => {
    await api.post('/api/auth/logout', {}).catch(() => {});
    resetStore();
    toast('Вы вышли из аккаунта', 'ok');
    navigate('/feed');
    rerender();
  });

  root.querySelectorAll('[data-action="paywall"], [data-action="extend"]').forEach((button) =>
    button.addEventListener('click', () => openPaywall({ reason: 'messages', onSuccess: () => renderMe(root) })),
  );
  root.querySelector('[data-action="promo"]')?.addEventListener('click', () =>
    openPromoCode({ onSuccess: () => renderMe(root) }),
  );
  root.querySelector('[data-action="merge-accounts"]')?.addEventListener('click', () => openAccountMergeSheet());

  root.querySelector('[data-action="cancel-sub"]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (button.dataset.confirm !== '1') {
      button.dataset.confirm = '1';
      button.textContent = 'Точно отменить? Нажмите ещё раз';
      return;
    }
    try {
      await api.post('/api/billing/cancel', {});
      toast('Подписка отменена, доступ до конца периода', 'warn', 3200);
      renderMe(root);
    } catch (error) {
      toast(error.message || 'Не получилось', 'error');
    }
  });

  root.querySelector('[data-action="record"]').addEventListener('click', () => openRecorder());

  root.querySelector('[data-action="copy-ref"]')?.addEventListener('click', async () => {
    const input = root.querySelector('[data-role="ref-link"]');
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Ссылка скопирована — отправьте её другу', 'ok', 3200);
    } catch {
      input.focus();
      input.select();
      toast('Скопируйте ссылку вручную', 'warn');
    }
  });

  root.querySelector('[data-action="rules"]')?.addEventListener('click', () => showIntro({ force: true }));

  root.querySelector('[data-action="delete-video"]')?.addEventListener('click', async () => {
    try {
      await api.delete('/api/me/video');
      toast('Видео удалено', 'warn');
      renderMe(root);
    } catch (error) {
      toast(error.message || 'Не получилось', 'error');
    }
  });

  const form = root.querySelector('[data-role="edit"]');
  const errorNode = form.querySelector('[data-role="error"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorNode.hidden = true;
    const data = Object.fromEntries(new FormData(form).entries());
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Сохраняем…';
    try {
      const saved = await api.patch('/api/me', {
        name: data.name,
        age: Number(data.age),
        city: data.city,
        job: data.job,
        purpose: data.purpose || 'dating',
        businessTitle: data.businessTitle || '',
        businessAbout: data.businessAbout || '',
        businessCategory: data.businessCategory || '',
        businessLink: data.businessLink || '',
        bio: data.bio,
        interests: String(data.interests || '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 8),
        showInReels: data.showInReels === 'on',
      });
      await refreshMe();
      if (saved?.referralReward?.rewarded) {
        toast(
          `Профиль заполнен! ${saved.referralReward.referrer} получил(а) +${saved.referralReward.days} дней PARAHUB+`,
          'ok',
          4200,
        );
      } else {
        toast('Анкета обновлена', 'ok');
      }
      renderMe(root);
    } catch (error) {
      errorNode.hidden = false;
      errorNode.textContent = error.message || 'Не сохранилось';
      submit.disabled = false;
      submit.textContent = 'Сохранить';
    }
  });

  function openRecorder() {
    const sheet = el(`
      <section class="sheet">
        <div class="sheet__handle"></div>
        <header class="sheet__head">
          <h2 class="sheet__title">${icon('camera')} Запись видео</h2>
          <p class="sheet__sub">До 10 секунд. Смотрите в камеру и расскажите о себе в одном предложении.</p>
        </header>
        <div class="sheet__body">
          <div class="recorder__director" data-role="director">
            <span class="recorder__director-title">Режиссёр 10 секунд</span>
            <div class="recorder__modes" role="group" aria-label="Режим съёмки">
              ${DIRECTOR_MODES.map(
                (mode) =>
                  `<button type="button" data-director-mode="${mode.id}" aria-pressed="false">${mode.label}</button>`,
              ).join('')}
            </div>
            <div class="recorder__coach" data-role="coach" aria-live="polite"></div>
          </div>
          <div class="recorder">
            <video autoplay muted playsinline></video>
            <button class="recorder__flip" type="button" data-action="switch-camera" aria-label="Переключить камеру" disabled>${icon('refresh')}<span>Сменить камеру</span></button>
            <div class="recorder__timer" hidden><i></i><span data-role="timer">0:00</span><span class="recorder__timer-total">/ 0:10</span></div>
          </div>
          <div class="recorder__controls">
            <button class="rec-btn" type="button" data-action="toggle" aria-label="Начать запись"><i></i></button>
            <div class="recorder__review-actions" hidden>
              <button class="btn recorder__publish" type="button" data-action="publish-video">Опубликовать</button>
              <button class="btn btn--ghost" type="button" data-action="retake-video">Перезаписать</button>
            </div>
          </div>
          <div class="recorder__progress" hidden>
            <div class="recorder__progress-track"><i data-role="progress-bar"></i></div>
            <span data-role="progress-label">0%</span>
          </div>
          <p class="rec-hint" data-role="hint">Нажмите, чтобы начать. Камера и микрофон нужны только для записи.</p>
        </div>
      </section>`);

    let stream = null;
    let recorder = null;
    let composition = null;
    let chunks = [];
    let startedAt = 0;
    let timer = 0;
    let elapsed = 0;
    let pendingFile = null;
    let previewUrl = '';
    let uploading = false;

    const videoEl = sheet.querySelector('video');
    const timerHost = sheet.querySelector('.recorder__timer');
    const timerLabel = sheet.querySelector('[data-role="timer"]');
    const toggle = sheet.querySelector('[data-action="toggle"]');
    const switchBtn = sheet.querySelector('[data-action="switch-camera"]');
    const hint = sheet.querySelector('[data-role="hint"]');
    const reviewActions = sheet.querySelector('.recorder__review-actions');
    const publishBtn = sheet.querySelector('[data-action="publish-video"]');
    const retakeBtn = sheet.querySelector('[data-action="retake-video"]');
    const progressHost = sheet.querySelector('.recorder__progress');
    const progressBar = sheet.querySelector('[data-role="progress-bar"]');
    const progressLabel = sheet.querySelector('[data-role="progress-label"]');
    const director = sheet.querySelector('[data-role="director"]');
    const coach = sheet.querySelector('[data-role="coach"]');
    const directorButtons = [...sheet.querySelectorAll('[data-director-mode]')];
    let selectedDirector = defaultDirectorMode(store.me?.purpose);

    const renderDirector = (active = -1) => {
      const mode = directorMode(selectedDirector);
      directorButtons.forEach((button) => {
        const activeMode = button.dataset.directorMode === selectedDirector;
        button.classList.toggle('is-active', activeMode);
        button.setAttribute('aria-pressed', String(activeMode));
      });
      coach.innerHTML = mode.prompts
        .map((prompt, index) => `<span data-prompt="${index}" class="${index === active ? 'is-active' : ''}">${prompt}</span>`)
        .join('');
      coach.dataset.mode = mode.id;
    };
    const lockDirector = (locked) => {
      director.classList.toggle('is-recording', locked);
      directorButtons.forEach((button) => {
        button.disabled = locked;
      });
    };
    directorButtons.forEach((button) => {
      button.addEventListener('click', () => {
        if (recorder?.state === 'recording') return;
        selectedDirector = button.dataset.directorMode;
        renderDirector();
        metrikaGoal('recorder_director_mode', { mode: selectedDirector });
      });
    });
    renderDirector();

    const stopStream = () => {
      clearInterval(timer);
      composition?.stop();
      composition = null;
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };

    const discardPreview = () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = '';
      pendingFile = null;
    };

    const closeRecorder = () => {
      stopStream();
      discardPreview();
    };

    let facing = 'user';
    let switching = false;

    function updateCameraSwitch() {
      const label = facing === 'environment' ? 'Включить фронтальную камеру' : 'Включить заднюю камеру';
      switchBtn.setAttribute('aria-label', label);
      switchBtn.title = label;
      videoEl.classList.toggle('is-mirrored', facing === 'user');
    }

    async function startPreview(mode) {
      const nextStream = await openPhoneCamera(mode);
      const track = nextStream.getVideoTracks()[0];
      const zoom = track?.getCapabilities?.().zoom;
      if (zoom && Number.isFinite(zoom.min) && zoom.min !== 1) {
        track.applyConstraints({ advanced: [{ zoom: zoom.min }] }).catch(() => {});
      }
      const actual = nextStream.getVideoTracks()[0]?.getSettings?.().facingMode;
      facing = actual === 'environment' || actual === 'user' ? actual : mode;
      stream = nextStream;
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.srcObject = null;
      videoEl.load();
      videoEl.srcObject = stream;
      videoEl.controls = false;
      videoEl.muted = true;
      updateCameraSwitch();
      await videoEl.play().catch(() => {});
      if (videoEl.readyState < 2) {
        await new Promise((resolve) => {
          const finish = () => {
            clearTimeout(timerFallback);
            resolve();
          };
          const timerFallback = setTimeout(finish, 1500);
          videoEl.addEventListener('loadeddata', finish, { once: true });
        });
      }
    }

    async function switchCamera() {
      if (switching || !stream || (recorder && recorder.state === 'recording')) return;
      switching = true;
      switchBtn.disabled = true;
      toggle.disabled = true;
      const previousFacing = facing;
      const nextFacing = previousFacing === 'user' ? 'environment' : 'user';
      stopStream();
      try {
        await startPreview(nextFacing);
        hint.textContent =
          facing === previousFacing
            ? 'Другая камера на этом устройстве не найдена.'
            : facing === 'environment'
              ? 'Задняя камера включена.'
              : 'Фронтальная камера включена.';
      } catch {
        try {
          await startPreview(previousFacing);
          hint.textContent = 'Не удалось переключить камеру. Вернули прежнюю.';
        } catch {
          hint.textContent = 'Камера недоступна. Разрешите доступ в браузере.';
        }
      } finally {
        switching = false;
        switchBtn.disabled = !stream;
        toggle.disabled = !stream;
      }
    }

    switchBtn.addEventListener('click', switchCamera);

    openSheet(sheet, { onClose: closeRecorder });

    (async () => {
      try {
        await startPreview('user');
        switchBtn.disabled = false;
      } catch {
        hint.textContent = 'Камера недоступна. Разрешите доступ в браузере или загрузите готовый файл.';
        toggle.disabled = true;
        toggle.style.opacity = '0.4';
        switchBtn.disabled = true;
      }
    })();

    const stop = () => {
      elapsed = (Date.now() - startedAt) / 1000;
      recorder?.stop();
      toggle.classList.remove('is-recording');
      timerHost.hidden = true;
      clearInterval(timer);
      renderDirector();
      lockDirector(false);
      hint.textContent = 'Сохраняем видео…';
    };

    toggle.addEventListener('click', () => {
      if (!stream) return;
      if (recorder && recorder.state === 'recording') {
        stop();
        return;
      }
      chunks = [];
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      try {
        composition = planPortraitRecording(videoEl, stream, { mirror: facing === 'user' });
        recorder = new MediaRecorder(composition.stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
      } catch {
        composition?.stop();
        composition = null;
        toast('Браузер не поддерживает запись видео', 'error');
        return;
      }
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        composition?.stop();
        composition = null;
      const blob = new Blob(chunks, { type: 'video/webm' });
        if (!blob.size) {
          hint.textContent = 'Запись пустая — попробуйте снова';
          toggle.disabled = false;
          switchBtn.disabled = !stream;
          lockDirector(false);
          return;
        }
        discardPreview();
        pendingFile = new File([blob], 'visit.webm', { type: 'video/webm' });
        previewUrl = URL.createObjectURL(blob);
        stopStream();
        videoEl.srcObject = null;
        videoEl.removeAttribute('src');
        videoEl.load();
        videoEl.src = previewUrl;
        videoEl.controls = true;
        videoEl.muted = false;
        videoEl.classList.remove('is-mirrored');
        videoEl.load();
        videoEl.play().catch(() => {
          videoEl.muted = true;
          videoEl.play().catch(() => {});
        });
        switchBtn.hidden = true;
        toggle.hidden = true;
        publishBtn.textContent = 'Опубликовать';
        publishBtn.disabled = false;
        retakeBtn.disabled = false;
        reviewActions.hidden = false;
        progressHost.hidden = true;
        lockDirector(false);
        hint.textContent = 'Проверьте видео. Всё понравилось? Опубликуйте или перезапишите.';
      };
      recorder.start(200);
      startedAt = Date.now();
      toggle.classList.add('is-recording');
      switchBtn.disabled = true;
      timerHost.hidden = false;
      lockDirector(true);
      hint.textContent = 'Идёт запись. Нажмите ещё раз, чтобы остановить.';
      timer = setInterval(() => {
        const seconds = Math.min(10, Math.floor((Date.now() - startedAt) / 1000));
        timerLabel.textContent = `0:${String(seconds).padStart(2, '0')}`;
        const activePrompt = directorPromptIndex(seconds);
        if (coach.dataset.phase !== String(activePrompt)) {
          coach.dataset.phase = String(activePrompt);
          coach.querySelectorAll('[data-prompt]').forEach((node) => {
            node.classList.toggle('is-active', Number(node.dataset.prompt) === activePrompt);
          });
        }
        if (seconds >= 10) stop();
      }, 250);
    });

    retakeBtn.addEventListener('click', async () => {
      if (uploading) return;
      discardPreview();
      publishBtn.textContent = 'Опубликовать';
      reviewActions.hidden = true;
      progressHost.hidden = true;
      toggle.hidden = false;
      switchBtn.hidden = false;
      lockDirector(false);
      renderDirector();
      toggle.disabled = true;
      switchBtn.disabled = true;
      videoEl.pause();
      videoEl.controls = false;
      videoEl.removeAttribute('src');
      videoEl.load();
      videoEl.muted = true;
      hint.textContent = 'Включаем камеру…';
      try {
        await startPreview(facing);
        toggle.disabled = false;
        switchBtn.disabled = false;
        hint.textContent = 'Нажмите, чтобы начать. Камера и микрофон нужны только для записи.';
      } catch {
        hint.textContent = 'Камера недоступна. Разрешите доступ в браузере.';
      }
    });

    publishBtn.addEventListener('click', async () => {
      if (!pendingFile || uploading) return;
      uploading = true;
      publishBtn.disabled = true;
      retakeBtn.disabled = true;
      reviewActions.hidden = true;
      progressHost.hidden = false;
      progressBar.style.width = '0%';
      progressLabel.textContent = '0%';
      hint.textContent = 'Загружаем видео… 0%';
      videoEl.pause();
      try {
        const uploaded = await uploadVideo(pendingFile, {
          durationSec: Math.min(elapsed, 10),
          onProgress: (percent) => {
            progressBar.style.width = `${percent}%`;
            progressLabel.textContent = `${percent}%`;
            hint.textContent = `Загружаем видео… ${percent}%`;
          },
        });
        metrikaGoal('video_uploaded');
        uploading = false;
        discardPreview();
        closeSheet();
        if (uploaded?.referralReward?.rewarded) {
          toast(
            `Профиль заполнен! ${uploaded.referralReward.referrer} получил(а) +${uploaded.referralReward.days} дней PARAHUB+`,
            'ok',
            4200,
          );
        } else if (uploaded?.profileCompleted) {
          toast('Видео-визитка записана. Профиль заполнен!', 'ok');
        } else {
          toast('Видео-визитка записана', 'ok');
        }
        renderMe(root);
      } catch (error) {
        uploading = false;
        progressHost.hidden = true;
        reviewActions.hidden = false;
        publishBtn.disabled = false;
        retakeBtn.disabled = false;
        publishBtn.textContent = 'Повторить загрузку';
        hint.textContent = error.message || 'Не удалось сохранить видео';
      }
    });
  }
}

function renderVideoPreview(host, video) {
  if (!video) {
    host.innerHTML = `
      <div class="video-preview">
        <div class="video-preview__empty">
          ${icon('camera')}
          <span>Пока нет видео. Загрузите готовый ролик или запишите прямо здесь.</span>
        </div>
      </div>`;
    return;
  }
  const moderation = video.moderationStatus || 'approved';
  host.innerHTML = `
    <div class="video-preview">
      <video src="${esc(video.url)}" ${video.poster ? `poster="${esc(video.poster)}"` : ''} muted loop playsinline autoplay></video>
    </div>
    ${moderation === 'pending'
      ? `<div class="video-moderation video-moderation--pending"><b>Видео на проверке.</b> Оно появится в ленте после одобрения владельцем.</div>`
      : moderation === 'rejected'
        ? `<div class="video-moderation video-moderation--rejected"><b>Видео отклонено.</b> Оно не опубликовано. Запишите новое видео — оно снова уйдёт на проверку.${video.moderationNote ? ` <span>${esc(video.moderationNote)}</span>` : ''}</div>`
        : ''}`;
}

function referralCard(refData) {
  const ref = refData || { code: '', invited: 0, daysEarned: 0 };
  const link = ref.inviteUrl || (ref.code ? `${location.origin}/?ref=${ref.code}` : '');
  const qrCard = ref.qrImageUrl || '/api/referrals/qr.png?format=card';
  const qrSquare = ref.qrSquareUrl || '/api/referrals/qr.png?format=square';
  const rewardDays = ref.rewardDays || 7;
  return `
    <div class="block">
      <div class="block__head">
        <h3>Пригласите друга</h3>
        <span class="pill">+${rewardDays} дней</span>
      </div>
      <p class="ref-card__text">
        Друг регистрируется по вашей ссылке, добавляет видео-визитку и заполняет «О себе» —
        вы получаете +${rewardDays} дней PARAHUB+ бесплатно. Бонус начисляется один раз за каждого
        друга и суммируется с бесплатными и оплаченными днями.
      </p>
      <div class="ref-link">
        <input class="input" readonly value="${esc(link)}" data-role="ref-link" aria-label="Ваша ссылка" />
        <button class="btn btn--ghost" type="button" data-action="copy-ref">Копировать</button>
      </div>
      <div class="ref-qr">
        <a class="ref-qr__card" href="${esc(qrCard)}" target="_blank" rel="noopener" aria-label="Открыть карточку с QR-кодом">
          <img src="${esc(qrCard)}" alt="QR-код PARAHUB с логотипом внутри для приглашения друга" width="1080" height="1350" loading="lazy" />
        </a>
        <div class="ref-qr__side">
          <b>${icon('sparkles')} Твой QR</b>
          <p>Внутри QR-кода — логотип PARAHUB. Сканируй сам или покажи другу.</p>
          <div class="ref-qr__downloads">
            <a class="btn btn--ghost" href="${esc(qrSquare)}&download=1" download="parahub-ref-${esc(ref.code)}-qr.png">Скачать QR</a>
            <a class="btn btn--ghost" href="${esc(qrCard)}&download=1" download="parahub-ref-${esc(ref.code)}-story.png">Карточка для сторис</a>
          </div>
        </div>
      </div>
      <div class="ref-stats">
        <span>Приглашено: <b>${ref.invited}</b></span>
        ${ref.pending ? `<span>Ждут заполнения профиля: <b>${ref.pending}</b></span>` : ''}
        <span>Бонусных дней: <b>${ref.daysEarned}</b></span>
        ${ref.code ? `<span>Код: <b>${esc(ref.code)}</b></span>` : ''}
        <span>Сканов QR: <b>${ref.qrScans || 0}</b></span>
        <span>Переходов по ссылке: <b>${ref.linkVisits || 0}</b></span>
      </div>
    </div>`;
}

function inviteProgressCard(invitedBy, profile) {
  if (!invitedBy || invitedBy.rewarded) return '';
  const checks = [
    { ok: Boolean(profile?.video), label: 'Видео-визитка' },
    { ok: Boolean(profile?.bio), label: 'О себе' },
  ];
  return `
    <div class="block invite-progress">
      <div class="block__head">
        <h3>Вас пригласил(а) ${esc(invitedBy.referrerName)}</h3>
        <span class="pill">+${invitedBy.rewardDays} дней другу</span>
      </div>
      <p class="ref-card__text">Заполните профиль — и ${esc(invitedBy.referrerName)} получит ещё ${invitedBy.rewardDays} дней PARAHUB+ в подарок.</p>
      <div class="invite-checks">
        ${checks
          .map(
            (item) =>
              `<span class="invite-check${item.ok ? ' is-done' : ''}">${icon(item.ok ? 'check' : 'plus')} ${esc(item.label)}</span>`,
          )
          .join('')}
      </div>
    </div>`;
}

function subscriptionCard(sub) {
  const monthPlan = store.plans.find((plan) => plan.id === 'month') || store.plans[0];
  const monthPrice = fmtPrice(monthPlan?.price || 899);
  const salesEnabled = directSalesEnabled();
  if (sub?.active) {
    const lifetime = Boolean(sub.lifetime);
    const until = new Date(sub.expiresAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    return `
      <div class="sub-card">
        <div class="sub-card__row">
          <span class="sub-card__icon">${icon('crown')}</span>
          <div>
            <div class="sub-card__title">${lifetime ? 'PARAHUB FIRST · бессрочно' : `PARAHUB+ · ${esc(sub.planTitle)}`}</div>
            <div class="sub-card__meta">${lifetime ? 'Бессрочная подписка · без даты окончания' : `Активен до ${esc(until)} · осталось ${sub.daysLeft} дн.`}</div>
          </div>
        </div>
        <ul class="benefit-list">
          <li>${icon('check')} Сообщения без ограничений</li>
          <li>${icon('check')} Видно, кто вас лайкнул</li>
        </ul>
        ${!salesEnabled && !lifetime ? `<p class="form-note sub-card__alt">Продлить PARAHUB+ можно промокодом или приглашением нового друга.</p>` : ''}
        ${lifetime || !salesEnabled ? '' : `<button class="btn" type="button" data-action="extend">${icon('plus')} Продлить · ${monthPrice}</button>`}
        ${lifetime ? '' : `<button class="link" type="button" data-action="promo" style="display:block;margin:10px auto 0;font-size:12px">У меня есть промокод</button>`}
        ${lifetime ? '' : `<button class="link" type="button" data-action="cancel-sub" style="display:block;margin:10px auto 0;font-size:12px">Отменить подписку</button>`}
      </div>`;
  }
  return `
    <div class="sub-card">
      <div class="sub-card__row">
        <span class="sub-card__icon">${icon('crown')}</span>
        <div>
          <div class="sub-card__title">PARAHUB+ не активен</div>
          <div class="sub-card__meta">Лента и лайки — бесплатно навсегда</div>
        </div>
      </div>
      <ul class="benefit-list">
        <li>${icon('check')} Сообщения и ответы в чате</li>
        <li>${icon('check')} Кто меня лайкнул</li>
        <li>${icon('check')} Приоритет в ленте и бейдж</li>
      </ul>
      <button class="btn" type="button" data-action="paywall">${icon(salesEnabled ? 'lock' : 'star')} ${salesEnabled ? 'Открыть сообщения' : 'Как открыть PARAHUB+'}</button>
      <button class="link" type="button" data-action="promo" style="display:block;margin:10px auto 0;font-size:12px">У меня есть промокод</button>
    </div>`;
}

function loginMethodsCard(identities = [], hasPassword = false) {
  const labels = { yandex: 'Яндекс ID', vk: 'VK ID', telegram: 'Telegram' };
  const marks = { yandex: 'Я', vk: 'VK', telegram: 'TG' };
  const methods = [];
  if (hasPassword) methods.push({ key: 'email', label: 'E-mail и пароль', mark: '@' });
  for (const identity of identities || []) {
    if (!identity?.provider || methods.some((method) => method.key === identity.provider)) continue;
    methods.push({
      key: identity.provider,
      label: labels[identity.provider] || identity.provider,
      mark: marks[identity.provider] || identity.provider.slice(0, 2).toUpperCase(),
    });
  }
  if (!methods.length) return '';
  return `
    <div class="block account-access">
      <div class="block__head">
        <h3>Вход и аккаунты</h3>
        <span class="pill">${methods.length} ${plural(methods.length, 'способ', 'способа', 'способов')}</span>
      </div>
      <p class="ref-card__text">Эти способы входа привязаны к вашей анкете. Если из-за них появился второй аккаунт, его можно объединить с этим.</p>
      <div class="account-methods">
        ${methods.map((method) => `<span class="account-method"><i>${esc(method.mark)}</i>${esc(method.label)}</span>`).join('')}
      </div>
      <button class="btn" type="button" data-action="merge-accounts">${icon('users')} Объединить аккаунты</button>
    </div>`;
}

export async function renderUser(root, id) {
  root.innerHTML = `
    <section class="screen screen--user">
      <header class="hdr">
        <button class="icon-btn" type="button" data-action="back" aria-label="Назад">${icon('back')}</button>
        <h1 style="font-size:17px">Анкета</h1>
      </header>
      <div class="scroll"><div class="skeleton" style="height:380px"></div></div>
    </section>`;

  root.querySelector('[data-action="back"]').addEventListener('click', () => history.back());

  let data;
  try {
    data = await api.get(`/api/profiles/${id}`);
  } catch (error) {
    root.querySelector('.scroll').innerHTML = `<div class="empty"><span class="empty__icon">${icon('alert')}</span><h3>Профиль не найден</h3><p>${esc(error.message)}</p></div>`;
    return;
  }

  if (data.isSelf) {
    navigate('/me');
    return;
  }

  const user = data.user;
  const video = data.video;
  const shared = sharedInterests(store.me, user);
  const pht = user.cosmetics || {};
  const phtFrame = ['frame_sunset', 'frame_neon', 'frame_duo'].includes(pht.frame) ? ` pht-${pht.frame}` : '';
  const phtHighlight = pht.highlight === 'highlight_gold' ? ' has-pht-highlight' : '';
  const phtBadge =
    pht.badge === 'badge_spark'
      ? ` <span class="pht-name-badge" title="Бейдж PHT «Искра»">${icon('sparkles')} Искра</span>`
      : pht.badge === 'badge_heart'
        ? ` <span class="pht-name-badge" title="Бейдж PHT «Сердце»">${icon('heart')} Сердце</span>`
        : '';
  const boostBadge = user.boostActive ? ` <span class="pht-boost-badge" title="Анкета поднята за PHT">${icon('sparkles')} В топе</span>` : '';
  const coverBadge = pht.cover ? ` <span class="pht-cover-badge" title="Коллекционная обложка PHT">${esc(PHT_COVERS[pht.cover] || 'Сезонный выпуск')}</span>` : '';
  const isShowcaseUser = ['business', 'both'].includes(user.purpose);
  const showcaseCategory = isShowcaseUser ? (store.showcaseCategories || []).find((cat) => cat.id === user.businessCategory)?.label || '' : '';
  let liked = data.liked;
  let likesCount = user.likesCount;

  root.innerHTML = `
    <section class="screen screen--user">
      <header class="hdr">
        <button class="icon-btn" type="button" data-action="back" aria-label="Назад">${icon('back')}</button>
        <h1 style="font-size:17px">Анкета</h1>
        <div class="hdr__spacer"></div>
        <button class="icon-btn" type="button" data-action="share" aria-label="Поделиться">${icon('share')}</button>
      </header>
      <div class="scroll">
        <div class="user-media${phtFrame}">
          ${video ? `<video src="${esc(video.url)}" ${video.poster ? `poster="${esc(video.poster)}"` : ''} muted loop playsinline autoplay></video>
            <button class="user-media__sound" type="button" data-action="sound" aria-label="Звук">${icon('mute')}</button>` : ''}
        </div>
        <div class="profile-hero${phtHighlight}" style="padding-top:0">
          ${avatar(user, { size: 72 })}
          <h2>${esc(user.name)}, ${esc(user.age)}${user.isDemo ? ` <span class="demo-badge" title="Демонстрационная анкета: лицензированное стоковое видео, не реальный пользователь">Демо-анкета</span>` : video?.moderationStatus === 'approved' ? ` <span class="verified-video" title="Видео-визитка прошла проверку">${icon('check')} Видео проверено</span>` : ''}${boostBadge}${phtBadge}${coverBadge}</h2>
          <p>${esc(user.city)} · ${esc(user.job || 'Работа не указана')}${presenceHtml(user, 'profile-presence') ? ` · ${presenceHtml(user, 'profile-presence')}` : ''}</p>
          <div class="chips">${shared.length ? `<span class="shared-chip" title="Общие интересы">${icon('sparkles')} Общие интересы: ${esc(shared.slice(0, 3).join(', '))}</span>` : ''}${(user.interests || []).map((interest) => `<span class="chip">${esc(interest)}</span>`).join('')}</div>
        </div>
        <div class="user-actions">
          <button class="btn ${liked ? 'btn--ghost' : ''}" type="button" data-action="like">
            ${icon('heart')} <span data-role="like-label">${liked ? 'Вы лайкнули' : 'Лайкнуть'}</span>
          </button>
          <button class="btn ${isPremium() ? '' : 'btn--locked'}" type="button" data-action="message">
            ${icon(isPremium() ? 'message' : 'lock')} Написать
          </button>
        </div>
        <p class="form-note" style="text-align:left;margin:-4px 0 14px">Лайк — бесплатно и без подписки. Сообщение — с PARAHUB+.</p>
        ${user.bio ? `<div class="block"><p class="bio-text">${esc(user.bio)}</p></div>` : ''}
        ${isShowcaseUser && (user.businessTitle || user.businessAbout) ? `<div class="block profile-business">
          <span class="pht-kicker">Витрина · ${esc(showcaseCategory || 'дело и таланты')}</span>
          <h3>${esc(user.businessTitle || user.job || 'О деле')}</h3>
          ${user.businessAbout ? `<p>${esc(user.businessAbout)}</p>` : ''}
          ${user.businessLink ? `<a href="${esc(user.businessLink)}" target="_blank" rel="noopener nofollow">Открыть дело или портфолио ↗</a>` : ''}
        </div>` : ''}
        ${!user.isDemo && store.me
          ? `<div class="pht-gift-card">
              <span class="pht-kicker">ПОЛОСА ПОДАРКОВ</span>
              <h3>Подарить <em>за PHT</em></h3>
              <p>Небольшой знак внимания. Подарок спишется с твоего баланса PHT и появится у собеседника в «Пульсе».</p>
              <div class="pht-gift-grid">
                ${PHT_GIFTS.map(
                  (gift) =>
                    `<button class="pht-gift-btn" type="button" data-pht-gift="${gift.id}" title="${esc(gift.title)} — ${gift.price} PHT"><span class="pht-gift-btn__stamp">${gift.mark}</span><b>${esc(gift.title)}</b><small>${gift.price} PHT</small></button>`,
                ).join('')}
              </div>
            </div>`
          : ''}
        <div class="block">
          <div class="kv">
            <div class="kv__row">${icon('pin')} <b>${esc(user.city)}</b></div>
            ${user.job ? `<div class="kv__row">${icon('briefcase')} <b>${esc(user.job)}</b></div>` : ''}
            <div class="kv__row">${icon('heart')} <b>${fmtCount(likesCount)}</b> ${plural(likesCount, 'лайк', 'лайка', 'лайков')}</div>
            ${video ? `<div class="kv__row">${icon('eye')} <b>${fmtCount(video.views)}</b> ${plural(video.views, 'просмотр', 'просмотра', 'просмотров')}</div>` : ''}
            <div class="kv__row">${icon('star')} <b>${esc(user.lookingFor || 'Общение')}</b></div>
            ${data.likesYou ? `<div class="kv__row kv__row--mutual">${icon('sparkles')} <b>Вы понравились этому человеку</b></div>` : ''}
          </div>
        </div>
        <div class="profile-safety">
          <button class="link" type="button" data-action="report">Пожаловаться</button>
          <button class="link" type="button" data-action="block">${data.blocked ? 'Разблокировать' : 'Заблокировать'}</button>
        </div>
      </div>
    </section>
  `;

  root.querySelector('[data-action="back"]').addEventListener('click', () => history.back());
  root.querySelector('[data-action="share"]').addEventListener('click', () => openShareSheet(user));

  const videoEl = root.querySelector('.user-media video');
  const soundButton = root.querySelector('[data-action="sound"]');
  if (videoEl && soundButton) {
    let checked = false;
    videoEl.addEventListener('timeupdate', () => {
      if (checked || videoEl.currentTime <= 0.8) return;
      checked = true;
      const knownSilent =
        'webkitAudioDecodedByteCount' in videoEl && videoEl.webkitAudioDecodedByteCount === 0;
      if (knownSilent || videoEl.mozHasAudio === false) soundButton.hidden = true;
    });
  }
  soundButton?.addEventListener('click', (event) => {
    if (!videoEl) return;
    videoEl.muted = !videoEl.muted;
    event.currentTarget.innerHTML = icon(videoEl.muted ? 'mute' : 'volume');
  });

  root.querySelector('[data-action="like"]').addEventListener('click', async (event) => {
    if (!store.me) {
      openAuth({ hint: 'Лайки бесплатны — нужен только аккаунт.', onSuccess: () => renderUser(root, id) });
      return;
    }
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await api.post(`/api/likes/${user.id}`);
      liked = result.liked;
      likesCount = result.likesCount;
      button.classList.toggle('btn--ghost', liked);
      button.querySelector('[data-role="like-label"]').textContent = liked ? 'Вы лайкнули' : 'Лайкнуть';
      if (liked && result.likesYou) toast('Взаимно! Самое время написать', 'ok');
    } catch (error) {
      toast(error.message || 'Не получилось', 'error');
    } finally {
      button.disabled = false;
    }
  });

  root.querySelector('[data-action="message"]').addEventListener('click', async () => {
    if (!store.me) {
      openAuth({ hint: 'Отправка сообщений — по подписке PARAHUB+.', onSuccess: () => renderUser(root, id) });
      return;
    }
    if (!isPremium()) {
      openPaywall({ reason: 'messages', onSuccess: () => renderUser(root, id) });
      return;
    }
    try {
      const { conversation } = await api.post('/api/conversations', { userId: user.id });
      navigate(`/chats/${conversation.id}`);
    } catch (error) {
      if (error.isSubscription) openPaywall({ reason: 'messages', onSuccess: () => renderUser(root, id) });
      else toast(error.message || 'Не удалось открыть чат', 'error');
    }
  });

  root.querySelectorAll('[data-pht-gift]').forEach((button) =>
    button.addEventListener('click', async () => {
      const gift = PHT_GIFTS.find((entry) => entry.id === button.dataset.phtGift);
      if (!gift) return;
      if (!store.me) {
        openAuth({ hint: 'Войдите, чтобы дарить подарки за PHT.', onSuccess: () => renderUser(root, id) });
        return;
      }
      button.disabled = true;
      try {
        await api.post('/api/pht/gifts/send', { recipientId: user.id, giftId: gift.id });
        toast(`Подарок «${gift.title}» отправлен · −${gift.price} PHT`, 'ok');
      } catch (error) {
        toast(error.message || 'Подарок не отправился', 'error');
      } finally {
        button.disabled = false;
      }
    }),
  );

  root.querySelector('[data-action="block"]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await api.post(`/api/users/${user.id}/block`, {});
      toast(result.blocked ? 'Пользователь заблокирован. Анкета скрыта из ленты и чатов' : 'Пользователь разблокирован', 'ok', 3600);
      if (result.blocked) navigate('/feed');
    } catch (error) {
      toast(error.message || 'Не получилось', 'error');
      button.disabled = false;
    }
  });

  root.querySelector('[data-action="report"]')?.addEventListener('click', () => {
    const reasons = [
      ['spam', 'Спам или навязчивая реклама'], ['scam', 'Мошенничество или обман'],
      ['insult', 'Оскорбления или агрессия'], ['adult', 'Неприемлемый контент 18+'],
      ['fake', 'Фейковая анкета или чужое дело'], ['other', 'Другое'],
    ];
    const node = el(`<section class="sheet report-sheet"><div class="sheet__handle"></div>
      <header class="sheet__head"><h2 class="sheet__title">Пожаловаться на анкету</h2><p class="sheet__sub">Жалобу увидит модератор. Расскажите, что не так — это помогает сохранить PARAHUB безопасным.</p></header>
      <div class="sheet__body">
        <label class="field"><span>Причина</span><select class="input" data-role="report-reason">${reasons.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label>
        <label class="field"><span>Комментарий для модератора (необязательно)</span><textarea class="textarea" data-role="report-comment" maxlength="500" placeholder="Что именно нарушает правила?"></textarea></label>
        <button class="btn" type="button" data-role="report-send">Отправить жалобу</button>
      </div></section>`);
    openSheet(node);
    node.querySelector('[data-role="report-send"]').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api.post(`/api/users/${user.id}/report`, {
          reason: node.querySelector('[data-role="report-reason"]').value,
          comment: node.querySelector('[data-role="report-comment"]').value,
        });
        closeSheet();
        toast('Жалоба отправлена. Спасибо, что помогаете', 'ok');
      } catch (error) {
        toast(error.message || 'Не удалось отправить жалобу', 'error');
        button.disabled = false;
      }
    });
  });
}
