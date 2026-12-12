(() => {
  const app = window.Telegram?.WebApp;
  app?.ready();
  app?.expand();
  const initData = app?.initData || '';
  const status = document.querySelector('#status');
  const mealsElement = document.querySelector('#meals');
  const dateElement = document.querySelector('#date');
  const dialog = document.querySelector('#dish-dialog');
  const dialogContent = document.querySelector('#dish-dialog-content');
  const tray = document.querySelector('#tray');
  const todayButton = document.querySelector('#today');
  const retry = document.querySelector('#retry');
  const previous = document.querySelector('#previous');
  const next = document.querySelector('#next');
  let today = '', requestedDate = '', request, photoAdmin = false, menuData, openPhoto;
  let selectedMeal, returnTo;

  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const safeURL = value => {
    if (!value) return '';
    try { const url = new URL(value, location.href); return url.protocol === 'https:' || url.origin === location.origin ? url.href : ''; } catch { return ''; }
  };
  const link = (label, value) => {
    const href = safeURL(value);
    if (!href) return null;
    const a = element('a', label);
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  };
  const addLink = (parent, label, value) => {
    const a = link(label, value);
    if (a) { const p = element('p'); p.append(a); parent.append(p); }
  };
  const sameImage = (a, b) => a.id === b.id && a.photo_id === b.photo_id && a.image_url === b.image_url;
  function orientImage(frame, rotation = 0) {
    frame.style.setProperty('--dish-image-angle', `${rotation}deg`);
    frame.classList.toggle('is-quarter-turn', rotation % 180 !== 0);
  }
  function updateRotation(dish, rotation) {
    dish.image_rotation = rotation;
    for (const dishes of Object.values(menuData?.meals || {})) {
      for (const item of dishes) {
        if (!sameImage(item, dish)) continue;
        item.image_rotation = rotation;
      }
    }
    if (openPhoto && sameImage(openPhoto.dish, dish)) {
      openPhoto.dish.image_rotation = rotation;
      orientImage(openPhoto.frame, rotation);
    }
  }
  function dishImageControls(dish) {
    const sourceMenu = menuData;
    const tools = element('div', '', 'dish-image-tools');
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'Редактирование фото блюда');
    const feedback = element('p', '', 'note');
    feedback.setAttribute('role', 'status');
    const left = element('button', '↶ Влево');
    const right = element('button', '↷ Вправо');
    left.setAttribute('aria-label', 'Повернуть фото на 90° влево');
    right.setAttribute('aria-label', 'Повернуть фото на 90° вправо');
    const remove = element('button', 'Удалить фото', 'remove-dish-image');
    const buttons = [left, right, remove];
    for (const button of buttons) button.type = 'button';
    async function edit(rotation) {
      const removing = rotation === undefined;
      if (removing) {
        const name = dish.translated_name || dish.name;
        if (!window.confirm('Удалить фото блюда «' + name + '» из меню на все даты? Автоматическая замена не появится.')) return;
      }
      buttons.forEach(button => { button.disabled = true; });
      feedback.textContent = '';
      const query = new URLSearchParams(dish.photo_id ? { photo_id: dish.photo_id } : { image_url: dish.image_url });
      if (!removing) query.set('rotation', rotation);
      try {
        const response = await fetch('/api/menu/dish/' + encodeURIComponent(dish.id) + '/image?' + query, {
          method: removing ? 'DELETE' : 'PATCH', headers: { 'X-Telegram-Init-Data': initData },
        });
        if (response.status === 409) {
          feedback.textContent = 'Фото уже изменилось. Закройте карточку и обновите меню.';
          return;
        }
        if (response.status === 403) {
          feedback.textContent = 'Не удалось подтвердить права модератора. Откройте меню заново через бота.';
          return;
        }
        if (!response.ok) throw new Error('HTTP ' + response.status);
        if (removing) {
          if (dialog.open && openPhoto && sameImage(openPhoto.dish, dish)) dialog.close();
          if (sourceMenu === menuData) load(requestedDate);
        } else {
          updateRotation(dish, rotation);
          feedback.textContent = 'Поворот сохранён.';
        }
      } catch {
        feedback.textContent = removing ? 'Не удалось удалить фото. Попробуйте ещё раз.' : 'Не удалось повернуть фото. Попробуйте ещё раз.';
      } finally {
        buttons.forEach(button => { button.disabled = false; });
      }
    }
    left.addEventListener('click', () => edit(((dish.image_rotation || 0) + 270) % 360));
    right.addEventListener('click', () => edit(((dish.image_rotation || 0) + 90) % 360));
    remove.addEventListener('click', () => edit());
    tools.append(...buttons);
    const panel = element('div', '', 'dish-image-panel');
    panel.append(tools, feedback);
    return panel;
  }
  function dishName(dish, tag) {
    const translated = dish.translated_name?.trim();
    const title = element(tag, translated || dish.name, 'dish-title');
    if (!translated) title.lang = 'ko';
    const names = [title];
    if (translated && translated !== dish.name) {
      const original = element('span', dish.name, 'original');
      original.lang = 'ko';
      names.push(original);
    }
    return names;
  }
  function dishCard(dish, course) {
    const card = element('button', '', 'dish-card');
    card.type = 'button';
    card.setAttribute('aria-haspopup', 'dialog');
    if (course) card.append(element('span', course, 'course-letter'));
    const title = element('span');
    title.append(...dishName(dish, 'span'));
    card.append(title);
    card.addEventListener('click', () => {
      returnTo = { card, top: window.scrollY };
      openDish(dish);
    });
    return card;
  }
  function openDish(dish) {
    dialogContent.replaceChildren();
    openPhoto = null;
    const content = element('div', '', 'content');
    const names = dishName(dish, 'h2');
    names[0].id = 'dish-dialog-title';
    content.append(...names);
    const imageURL = dish.image_status !== 'not_found' ? safeURL(dish.image_url) : '';
    if (imageURL) {
      const figure = element('figure');
      const caption = dish.image_kind === 'cafeteria' ? 'Фото из столовой' : 'Пример изображения. Блюдо в столовой может отличаться';
      const frame = element('div', '', 'dish-photo');
      const img = element('img', '', 'dialog-image');
      img.src = imageURL; img.alt = dish.image_kind === 'cafeteria' ? 'Фото блюда из столовой' : 'Пример изображения блюда'; img.referrerPolicy = 'no-referrer';
      img.onerror = () => figure.remove();
      orientImage(frame, dish.image_rotation);
      frame.append(img);
      openPhoto = { dish, frame };
      figure.append(frame, element('figcaption', caption + (dish.image_status === 'needs_review' ? '. Изображение требует проверки.' : ''), 'note'));
      content.append(figure);
      if (photoAdmin) content.append(dishImageControls(dish));
    }
    if (dish.short_description) content.append(element('p', dish.short_description));
    if (dish.description) content.append(element('p', dish.description));
    if (dish.ingredients?.length) content.append(element('p', 'Типичные ингредиенты (не состав столовой): ' + dish.ingredients.join(', ')));
    if (dish.needs_review) content.append(element('p', 'Описание требует проверки.', 'note'));
    if (imageURL) {
      if (dish.image_author) content.append(element('p', 'Автор: ' + dish.image_author, 'note'));
      addLink(content, 'Источник изображения', dish.image_source);
      if (dish.image_license) {
        const license = link('Лицензия: ' + dish.image_license, dish.image_license_url);
        const p = element('p'); p.append(license || document.createTextNode('Лицензия: ' + dish.image_license)); content.append(p);
      }
    }
    (dish.sources || []).forEach((source, i) => addLink(content, 'Источник описания ' + (i + 1), source));
    if (!dish.short_description && !dish.description && !dish.ingredients?.length && !imageURL && !dish.sources?.length) content.append(element('p', 'Подробности пока не подготовлены.', 'note'));
    dialogContent.append(content);
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    openPhoto = null;
    dialogContent.replaceChildren();
    if (returnTo?.card.isConnected) {
      returnTo.card.focus({ preventScroll: true });
      window.scrollTo(0, returnTo.top);
    }
    returnTo = null;
  });
  const back = app?.BackButton;
  if (back && app.isVersionAtLeast?.('6.1')) {
    back.onClick(() => {
      if (dialog.open) dialog.close();
      else if (tray.open) tray.close();
    });
    const observer = new MutationObserver(() => {
      if (dialog.open || tray.open) back.show();
      else back.hide();
    });
    for (const modal of [dialog, tray]) observer.observe(modal, { attributeFilter: ['open'] });
  }
  document.querySelector('#dish-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  // d.id refers to cafeteria_dishes, not a row in the schedule.
  function comparable(a, b) {
    const names = new Map();
    for (const { id, name } of [...a, ...b]) {
      if (!Number.isSafeInteger(id) || id <= 0 || typeof name !== 'string' || !name.trim()) return false;
      if (names.has(id) && names.get(id) !== name) return false;
      names.set(id, name);
    }
    return true;
  }
  function firstExtra(dishes, other) {
    const remaining = new Map();
    for (const { id } of other) remaining.set(id, (remaining.get(id) || 0) + 1);
    return dishes.find(({ id }) => {
      const count = remaining.get(id);
      if (!count) return true;
      remaining.set(id, count - 1);
      return false;
    });
  }
  function renderMeal(panel, dishes) {
    const groups = new Map();
    for (const dish of dishes) {
      if (dish.kind === 'notice') continue;
      const course = (dish.course || '').trim();
      if (!groups.has(course)) groups.set(course, []);
      groups.get(course).push(dish);
    }
    const full = element('div');
    full.id = panel.id + '-full';
    const courses = [...groups.keys()].sort((a, b) => !a ? 1 : !b ? -1 : a.localeCompare(b));
    for (const course of courses) {
      const group = element('div', '', 'course-group');
      group.append(element('h3', course ? 'Группа ' + course : 'Без группы'));
      groups.get(course).forEach(dish => group.append(dishCard(dish)));
      full.append(group);
    }
    const a = groups.get('A'), b = groups.get('B');
    if (groups.size !== 2 || !a || !b || !comparable(a, b)) {
      panel.append(full);
      return;
    }
    const summary = element('div', '', 'comparison');
    const firstA = firstExtra(a, b), firstB = firstExtra(b, a);
    if (!firstA && !firstB) {
      summary.append(element('h3', 'Одинаково в A и B'));
      a.forEach(dish => summary.append(dishCard(dish)));
    } else {
      summary.append(element('h3', firstA && firstB ? 'Чем отличаются · по одному блюду' :
        `Только в ${firstA ? 'A' : 'B'} · первое отличие`));
      if (firstA) summary.append(dishCard(firstA, 'A'));
      if (firstB) summary.append(dishCard(firstB, 'B'));
    }
    const all = element('button', `Все блюда · A ${a.length} / B ${b.length}`, 'show-all');
    const backToSummary = element('button', 'К сравнению', 'show-summary');
    all.setAttribute('aria-controls', full.id);
    all.setAttribute('aria-expanded', 'false');
    full.hidden = true;
    all.addEventListener('click', () => {
      summary.hidden = true;
      full.hidden = false;
      all.setAttribute('aria-expanded', 'true');
      backToSummary.focus();
    });
    backToSummary.addEventListener('click', () => {
      full.hidden = true;
      summary.hidden = false;
      all.setAttribute('aria-expanded', 'false');
      all.focus();
    });
    summary.append(all);
    full.prepend(backToSummary);
    panel.append(summary, full);
  }
  const labels = new Map([['BREAKFAST', 'Завтрак'], ['LUNCH', 'Обед'], ['DINNER', 'Ужин']]);
  function render(data) {
    const keys = Object.keys(data.meals).filter(key => data.meals[key].some(dish => dish.kind !== 'notice'));
    if (!keys.length) {
      status.textContent = 'На эту дату меню пока нет.';
      retry.textContent = 'Обновить';
      retry.hidden = false;
      return;
    }
    const order = [...labels.keys()];
    const rank = key => labels.has(key) ? order.indexOf(key) : order.length;
    keys.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    let initial = keys.includes(selectedMeal) ? selectedMeal : keys[0];
    if (selectedMeal === undefined && data.date === data.today) {
      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hourCycle: 'h23' }).format());
      initial = order.slice(hour < 11 ? 0 : hour < 16 ? 1 : 2).find(key => keys.includes(key)) ?? keys[0];
    }
    const sections = new Map();
    function select(key) {
      selectedMeal = key;
      mealsElement.dataset.meal = key;
      for (const [meal, { button, panel }] of sections) {
        button.setAttribute('aria-expanded', String(key === meal));
        panel.hidden = key !== meal;
      }
    }
    for (const key of keys) {
      const section = element('section');
      const heading = element('h2');
      const button = element('button', labels.get(key) || key || 'Без названия', 'meal-toggle');
      const panel = element('div');
      panel.id = 'meal-' + sections.size;
      button.setAttribute('aria-controls', panel.id);
      button.addEventListener('click', () => {
        select(key);
        button.scrollIntoView({ block: 'nearest' });
      });
      sections.set(key, { button, panel });
      heading.append(button);
      renderMeal(panel, data.meals[key]);
      section.append(heading, panel);
      mealsElement.append(section);
    }
    select(initial);
  }
  const dateFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  function showDate(value) {
    const label = value ? dateFormat.format(new Date(value + 'T12:00:00Z')).replace(/\.$/, '') : '';
    dateElement.textContent = label ? (value === today ? 'Сегодня · ' : '') + label[0].toUpperCase() + label.slice(1) : 'Сегодня';
    todayButton.hidden = !value || value === today;
    previous.disabled = next.disabled = !value && !today;
  }
  function requireTelegram(message) {
    status.textContent = message;
    previous.disabled = next.disabled = todayButton.disabled = true;
    document.querySelector('#tray-open').hidden = true;
    document.querySelector('#moderation-link').hidden = true;
  }
  async function load(value = '') {
    if (!initData) return requireTelegram('Откройте меню через Telegram-бота.');
    requestedDate = value;
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    if (dialog.open) dialog.close();
    if (tray.open) tray.close();
    menuData = openPhoto = null;
    photoAdmin = false;
    mealsElement.replaceChildren();
    delete mealsElement.dataset.meal;
    retry.hidden = true;
    showDate(value);
    window.dispatchEvent(new Event('menu:loading'));
    status.textContent = 'Загружаем меню…';
    mealsElement.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/menu' + (value ? '?date=' + encodeURIComponent(value) : ''), { headers: { 'X-Telegram-Init-Data': initData }, signal, cache: 'no-store' });
      if (signal.aborted) return;
      if (response.status === 401) return requireTelegram('Не удалось подтвердить Telegram. Закройте и снова откройте меню через бота.');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (signal.aborted) return;
      if (!data.date || data.date !== (value || data.today)) throw new Error('Unexpected menu date');
      today = data.today;
      requestedDate = data.date;
      showDate(data.date);
      status.textContent = '';
      render(data);
      photoAdmin = data.photo_admin;
      menuData = data;
      window.dispatchEvent(new CustomEvent('menu:loaded', { detail: data }));
    } catch {
      if (signal.aborted) return;
      mealsElement.replaceChildren();
      status.textContent = 'Не удалось загрузить меню.';
      retry.textContent = 'Повторить';
      retry.hidden = false;
    } finally {
      if (!signal.aborted) mealsElement.removeAttribute('aria-busy');
    }
  }
  function move(days) {
    const date = requestedDate || today;
    if (!date) return;
    const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days);
    load(d.toISOString().slice(0, 10));
  }
  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  todayButton.addEventListener('click', () => load());
  retry.addEventListener('click', () => load(requestedDate));
  load();
})();
