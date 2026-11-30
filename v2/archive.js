import { createReferenceList } from './reference-list.js?v=34d9686e';
import { projects } from './projects.js?v=a2e39cde';
import { createFilmstrip } from './filmstrip.js?v=c5b06225';
import { createProjectPlayer } from './player.js?v=f9bdae87';
import { startProjectTransition } from './project-opening.js?v=ff6b96a8';
import { wordmark } from './wordmark.js';

const collections = {
  all: { path: '/', label: 'Всё' },
  fashion: { path: '/fashion/', label: 'Бренды' },
  product: { path: '/product/', label: 'Реклама' },
  art: { path: '/art/', label: 'Арты' },
};
const collectionEntries = Object.entries(collections);
const categoryByPath = new Map(collectionEntries.map(([id, { path }]) => [path.slice(0, -1), id]));

const archive = document.querySelector('#archive');
archive.innerHTML = `
  <header class="masthead">
    <a href="/" class="wordmark" aria-label="Konstantin Trubitsin, все работы">${wordmark}</a>
    <a class="role" href="/" aria-label="На главную">ИИ-креатор</a>
    <a href="/bio/" class="about-link" data-about>Обо мне</a>
  </header>
  <nav class="archive-bar" aria-label="Портфолио">
    <div class="filters" aria-label="Категория">
      ${collectionEntries.map(([id, { path, label }]) =>
        `<a href="${path}" data-filter="${id}">${label}</a>`).join('')}
      <output id="total" aria-label="Количество работ"></output>
    </div>
    <div class="modes" aria-label="Режим просмотра">
      <button data-mode="slider" aria-pressed="true">Слайдер</button>
      <button data-mode="list" aria-pressed="false">Список</button>
    </div>
  </nav>
  <section id="slider" class="slider" aria-label="Слайдер работ">
    <canvas class="filmstrip" aria-hidden="true"></canvas>
    <div class="frame-caption" aria-hidden="true"><span></span></div>
    <span class="mobile-project-title" aria-hidden="true"></span>
    <a class="feature" id="feature" href="#seasoned">
      <div class="feature-frame" aria-hidden="true"></div>
      <div class="feature-title">
        <h1 id="active-title"></h1>
        <span class="open-project" aria-hidden="true">Открыть ↗</span>
      </div>
    </a>
    <aside class="rail" aria-label="Выбор работы">
      <div class="rail-controls">
        <output id="position" aria-live="polite"></output>
        <div>
          <button id="previous" aria-label="Предыдущая работа">↑</button>
          <button id="forward" aria-label="Следующая работа">↓</button>
        </div>
      </div>
      <div id="thumbnails" class="thumbnails"></div>
    </aside>
  </section>
  <section id="list" class="list reference-list" aria-label="Список работ" hidden>
    <ol id="work-list"></ol>
    <div class="list-strip"></div>
  </section>
  <dialog class="bio-panel" aria-labelledby="bio-title">
    <div class="bio-inner" tabindex="-1" autofocus>
      <a href="/" class="bio-wordmark" aria-label="Константин Трубицин, на главную">${wordmark}</a>
      <output class="bio-progress" aria-label="Прокрутка">0%</output>
      <div class="bio-body">
        <h1 id="bio-title">Константин Трубицин</h1>
        <p>Я Костя, ИИ-креатор и дизайнер. Создаю визуальные концепции, рекламные ролики и продуктовые видео.</p>
        <p>Работаю с генеративными инструментами, графикой и монтажом. Могу вести проект целиком или подключаться к команде.</p>
        <p>Недавние клиенты — платформа фит от рокетбанка, рубрик робототехника, ai-платформа снэпбилд и бренд одежды seasoned.</p>
        <p>Работы — ${collectionEntries.slice(1).map(([, { path, label }]) =>
          `<a href="${path}">${label}</a>`).join(', ')}.</p>
        <address>
          Контакты — <a href="https://t.me/konstantrubitsin" target="_blank" rel="noreferrer">@konstantrubitsin&nbsp;↗</a><br>
          <a href="mailto:kosta.trubitzin@gmail.com">kosta.trubitzin@gmail.com&nbsp;↗</a>.
        </address>
        <button class="resume-trigger">Смотреть резюме ↗</button>
      </div>
    </div>
  </dialog>
  <dialog class="resume-panel" aria-label="Резюме Константина Трубицина">
    <div class="resume-bar" tabindex="-1" autofocus>
      <a href="/konstantin-trubitsin-resume.pdf?v=34e05672" download>Скачать PDF ↓</a>
      <button type="button" class="resume-close">Закрыть ×</button>
    </div>
    <div class="resume-pages" tabindex="0" aria-label="Страницы резюме"></div>
  </dialog>
  <div class="intro" aria-hidden="true" hidden>
    <div class="intro-progress"><span class="intro-count">00</span><span class="intro-total"></span></div>
  </div>
`;

const $ = (selector) => archive.querySelector(selector);
const filters = [...archive.querySelectorAll('[data-filter]')];
const modes = [...archive.querySelectorAll('[data-mode]')];
const feature = $('#feature');
const rail = $('#thumbnails');
const list = $('#work-list');
const bio = $('.bio-panel');
const resume = $('.resume-panel');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const format = (number) => String(number).padStart(2, '0');
const archiveTitles = {
  '': 'Константин Трубицин — портфолио AI-креатора',
  ...Object.fromEntries(collectionEntries.slice(1).map(([, { path, label }]) =>
    [path.slice(0, -1), label + ' — Константин Трубицин'])),
  '/bio': 'Обо мне — Константин Трубицин, ИИ-креатор и дизайнер',
  '/commerce': 'Коммерческие проекты — Константин Трубицин, AI-креатор',
};
const catalog = projects;
let category;
let visible = [];
let active = 0;
const isPhone = matchMedia('(max-width: 599px)');
let mode = !isPhone.matches && localStorage.getItem('portfolio-view') === 'list' ? 'list' : 'slider';
let currentProject = null;
let currentProjectHash = '';
let lastFocus = null;
let stopTransition = null;

const player = createProjectPlayer({
  onClose: returnToArchive,
  onNext: () => {
    const pool = visible.some(project => project === currentProject) ? visible : projects;
    const next = pool[(pool.indexOf(currentProject) + 1) % pool.length];
    if (next !== currentProject) openProject(next, true);
  },
});
document.body.append(player.element);
const referenceList = createReferenceList({
  list,
  onSelect(id) {
    const index = visible.findIndex(work => work.id === id);
    if (index >= 0) select(index, false);
  },
});

const colors = new Map();
const filmstrip = createFilmstrip($('.filmstrip'), {
  reducedMotion,
  onSelect(index) {
    const selected = visible.indexOf(catalog[index]);
    if (selected < 0) return;
    active = selected;
    renderFeature(false);
  },
  onOpen(index, preview) {
    openProject(catalog[index], false, preview);
  },
  onHover(work, box) {
    const caption = $('.frame-caption');
    caption.classList.toggle('is-revealed', Boolean(work && box));
    if (!work || !box) return;
    const viewport = $('#slider').getBoundingClientRect();
    const left = Math.max(0, box.left - viewport.left);
    const right = Math.min(viewport.width, box.left + box.width - viewport.left);
    caption.style.left = left + 'px';
    caption.style.top = box.top - viewport.top + 'px';
    caption.style.width = Math.max(0, right - left) + 'px';
    caption.classList.toggle('is-instagram', Boolean(work.instagram));
    caption.firstElementChild.textContent = work.instagram ? '@' + work.instagram : work.title;
  },
  onColor(id, color) {
    colors.set(id, color);
    const tile = $('.list-strip [data-project="' + id + '"]');
    tile?.style.setProperty('--tile-color', 'rgb(' + color.join(' ') + ')');
  },
});

const marks = [[$('.wordmark'), 8], [$('.bio-wordmark'), 20]];
function fitWordmarks() {
  const width = document.documentElement.clientWidth;
  for (const [mark, mobileMargin] of marks) {
    const margin = width <= 599 ? mobileMargin : 40;
    const textWidth = mark.offsetWidth;
    if (textWidth) mark.style.setProperty('--mark-scale', String((width - margin) / textWidth));
  }
}
window.addEventListener('resize', fitWordmarks);
const markSize = new ResizeObserver(fitWordmarks);
for (const [mark] of marks) markSize.observe(mark);
bio.addEventListener('scroll', () => {
  const progress = bio.scrollTop / Math.max(1, bio.scrollHeight - bio.clientHeight);
  $('.bio-progress').value = Math.round(progress * 100) + '%';
});
fitWordmarks();

function poster(work) {
  const image = new Image();
  image.alt = '';
  image.decoding = 'async';
  image.src = work.cover || work.clips[0].poster;
  if (work.coverX !== undefined || work.coverY !== undefined) {
    image.style.objectPosition = `${(work.coverX ?? .5) * 100}% ${(work.coverY ?? .5) * 100}%`;
  }
  if (work.coverY === 0) image.style.transformOrigin = 'center top';
  return image;
}

function renderFeature(animate) {
  const work = visible[active];
  feature.href = projectRoute(work);
  $('#active-title').textContent = work.title;
  $('.mobile-project-title').textContent = work.title;
  $('#position').textContent = format(active + 1) + ' / ' + format(visible.length);
  if (animate && !reducedMotion.matches) {
    $('#active-title').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  }
}

function select(index, animate = true) {
  const next = (index + visible.length) % visible.length;
  filmstrip.go(catalog.indexOf(visible[next]), !animate);
  if (!animate) {
    active = next;
    renderFeature(false);
  }
}

function projectLink(work, className) {
  const link = document.createElement('a');
  link.href = projectRoute(work);
  link.className = className;
  link.addEventListener('click', (event) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    openProject(work);
  });
  return link;
}

function renderCatalog() {
  settleView();
  rail.replaceChildren();
  const listStrip = $('.list-strip');
  filmstrip.setItems(catalog, catalog.indexOf(visible[active]), category);

  for (const [index, work] of visible.entries()) {
    const button = document.createElement('button');
    button.className = 'thumbnail';
    button.setAttribute('aria-label', work.title);
    button.addEventListener('click', () => {
      if (index === active) openProject(work);
      else select(index);
    });
    rail.append(button);
  }

  if (!list.children.length) {
    for (const [index, work] of catalog.entries()) {
      const row = document.createElement('li');
      row.style.setProperty('--row-delay', index * 16 + 'ms');
      const link = projectLink(work, 'work-row');
      link.dataset.project = work.id;
      for (const [tag, text, className] of [
        ['span', format(index)],
        ['strong', work.title, work.title.startsWith('@') && 'work-row__handle'],
        ['span', work.listLabel],
        ['span', '↗'],
      ]) {
        const cell = document.createElement(tag);
        cell.textContent = text;
        if (className) cell.className = className;
        link.append(cell);
      }
      row.append(link);
      list.append(row);

      const tile = projectLink(work, 'list-tile');
      tile.dataset.project = work.id;
      tile.tabIndex = -1;
      tile.setAttribute('aria-label', work.title);
      const still = poster(work);
      still.loading = 'lazy';
      still.addEventListener('load', () => filmstrip.sample(work, still), { once: true });
      if (still.complete) filmstrip.sample(work, still);
      tile.append(still);
      listStrip.append(tile);
    }
  }
  for (const [index, work] of catalog.entries()) {
    const excluded = !visible.includes(work);
    const row = list.children[index];
    const tile = listStrip.children[index];
    row.toggleAttribute('data-excluded', excluded);
    row.inert = excluded;
    tile.toggleAttribute('data-excluded', excluded);
    tile.inert = excluded;
    if (colors.has(work.id)) tile.style.setProperty('--tile-color', 'rgb(' + colors.get(work.id).join(' ') + ')');
  }

  $('#total').value = '(' + format(visible.length) + ')';
  const selected = filters.find(link => link.dataset.filter === category);
  const total = $('#total');
  requestAnimationFrame(() => {
    total.style.transform = 'translateY(' + (selected.offsetTop || 0) + 'px)';
  });
  archive.dataset.category = category;
  filters.forEach(link => link.setAttribute('aria-current', link === selected ? 'page' : 'false'));
  referenceList.refresh(visible[active]?.id);
  renderFeature(false);
}

let modeRevision = 0;

function settleView() {
  if (!archive.classList.contains('view-morphing')) return;
  modeRevision++;
  archive.classList.remove('view-morphing');
  $('#slider').hidden = mode === 'list';
  filmstrip.toList(mode === 'list', true);
}

function showMode(nextMode, animate = true) {
  const changed = archive.dataset.view !== nextMode;
  if (!changed) return;
  const revision = ++modeRevision;
  const isList = nextMode === 'list';
  const transition = animate && !reducedMotion.matches;
  mode = nextMode;
  archive.dataset.view = mode;
  if (!isList) fitWordmarks();
  if (!isPhone.matches) localStorage.setItem('portfolio-view', mode);
  modes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  $('#slider').hidden = isList && !transition;
  $('#list').hidden = !isList;
  referenceList.setMode(isList, visible[active]?.id);
  archive.classList.toggle('view-morphing', transition);
  filmstrip.toList(isList, !transition).then(() => {
    if (revision !== modeRevision) return;
    archive.classList.remove('view-morphing');
    $('#slider').hidden = isList;
  });
  if (!isList) {
    renderFeature(transition);
    filmstrip.refresh();
  } else if (transition) {
    [...list.children].slice(0, 12).forEach((row, index) => row.animate(
      [{ transform: 'translateY(-100%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { delay: 130 + index * 17, duration: 360, easing: 'ease-out', fill: 'backwards' },
    ));
  }
}

function plainClick(event) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function projectRoute(work) {
  return '/projects/' + work.id + '/';
}

function projectFromLocation() {
  const route = location.pathname.match(/^\/projects\/([^/]+)\/?$/)?.[1];
  const hash = location.hash.slice(1);
  const slug = route || hash;
  if (!slug) return {};
  const matchesClip = (clip, key) => clip.legacyId === key || clip.routeAlias === key;
  const work = projects.find(project => project.id === slug)
    || projects.find(project => project.clips.some(clip => matchesClip(clip, slug)));
  const clipIndex = work?.clips.findIndex(clip => matchesClip(clip, hash || slug)) ?? -1;
  return { work, clipIndex: Math.max(clipIndex, 0) };
}

function openingFrames(options) {
  if (mode === 'slider') return filmstrip.snapshot(options);
  return [...$('.list-strip').children].flatMap((tile, slot) => {
    const rect = tile.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) return [];
    const id = tile.dataset.project;
    return [{
      id, slot, image: tile.querySelector('img'), x: rect.left, y: rect.top, width: rect.width, height: rect.height,
      coverX: catalog[slot].coverX ?? .5,
      coverY: catalog[slot].coverY ?? .5,
      tint: Number(tile.hasAttribute('data-excluded')), color: colors.get(id) || [180, 180, 180],
      movement: 0, zoom: 1,
    }];
  });
}

function cancelTransition() {
  stopTransition?.();
  stopTransition = null;
}

function openProject(work, replace = false, preview = null) {
  settleView();
  cancelTransition();
  const frames = !replace && !reducedMotion.matches ? openingFrames() : [];
  filmstrip.setPreviewsPaused(true);
  const index = visible.indexOf(work);
  if (index !== -1) select(index, false);
  if (!currentProject) lastFocus = document.activeElement;
  currentProject = work;
  const url = projectRoute(work);
  currentProjectHash = url;
  if (replace) history.replaceState(history.state, '', url);
  else history.pushState({ archiveOverlay: true, category }, '', url);
  document.title = work.title + ' — Константин Трубицин';
  player.open(work, 0, { autoplay: !replace, preview: preview?.media });
  if (frames.length) {
    stopTransition = startProjectTransition({
      archive, dialog: player.element, frames, projectId: work.id,
      lendSurface: filmstrip.lendSurface, firstFrame: preview?.firstFrame,
    });
  }
}

function returnToArchive() {
  if (!currentProject && !bio.open) return;
  if (history.state?.archiveOverlay) history.back();
  else {
    history.replaceState(null, '', collections[category].path);
    syncLocation();
  }
}

function closeProjectIntoArchive(path) {
  const stillEntering = player.element.classList.contains('is-entering');
  cancelTransition();
  const previous = currentProject;
  currentProject = null;
  currentProjectHash = '';
  const cameFromList = mode === 'list';
  if (cameFromList) showMode('slider', false);
  const index = visible.indexOf(previous);
  if (index !== -1) select(index, false);
  renderFeature(false);
  const focusTarget = cameFromList || !lastFocus?.isConnected ? feature : lastFocus;
  const finish = () => {
    stopTransition = null;
    player.close();
    if (path !== '/bio') focusTarget.focus({ preventScroll: true });
  };
  const returningToGallery = categoryByPath.has(path);
  if (returningToGallery && index !== -1 && !stillEntering && !reducedMotion.matches &&
      !document.fullscreenElement && !player.element.querySelector('video')?.webkitDisplayingFullscreen) {
    stopTransition = startProjectTransition({
      archive, dialog: player.element, frames: openingFrames({ repaint: true }),
      projectId: previous.id,
      lendSurface: filmstrip.lendSurface, returning: true, onComplete: finish,
    });
  }
  if (!stopTransition) finish();
}

function syncLocation() {
  const path = location.pathname.replace(/\/$/, '');
  const lastCategory = history.state?.category;
  const { work, clipIndex } = projectFromLocation();
  filmstrip.setPreviewsPaused(Boolean(work) || path === '/bio');
  const fallback = Object.hasOwn(collections, lastCategory) ? lastCategory : 'all';
  const nextCategory = path === '/bio' || path.startsWith('/projects/') ? fallback
    : categoryByPath.get(path) || 'all';
  if (category !== nextCategory) {
    if (player.element.classList.contains('is-returning')) cancelTransition();
    category = nextCategory;
    visible = catalog.filter(work => category === 'all' || work.collection === category);
    active = Math.max(0, visible.findIndex(work => work.id === 'seasoned'));
    renderCatalog();
  }
  document.title = work ? work.title + ' — Константин Трубицин' : archiveTitles[path] ?? archiveTitles[''];
  const route = location.pathname + location.hash;
  if (!work && currentProject) {
    closeProjectIntoArchive(path);
  } else if (work && (work !== currentProject || route !== currentProjectHash)) {
    cancelTransition();
    if (!currentProject) lastFocus = document.activeElement;
    const index = visible.indexOf(work);
    if (index !== -1) select(index, false);
    currentProject = work;
    currentProjectHash = route;
    player.open(work, clipIndex, { autoplay: false });
  }
  if (path === '/bio' && !bio.open) {
    if (player.element.classList.contains('is-returning')) cancelTransition();
    bio.showModal();
    bio.scrollTop = 0;
    fitWordmarks();
  } else if (path !== '/bio' && bio.open) {
    if (resume.open) resume.close();
    bio.close();
    if (!currentProject) renderFeature(false);
    $('[data-about]').focus({ preventScroll: true });
  }
}

filters.forEach(link => link.addEventListener('click', (event) => {
  if (!plainClick(event)) return;
  event.preventDefault();
  if (category === link.dataset.filter) return;
  history.pushState(null, '', link.getAttribute('href'));
  syncLocation();
}));
modes.forEach(button => button.addEventListener('click', () => showMode(button.dataset.mode)));
for (const home of [$('.wordmark'), $('.role')]) {
  home.addEventListener('click', event => {
    if (!plainClick(event)) return;
    event.preventDefault();
    if (location.pathname !== '/' || location.hash) history.pushState(null, '', '/');
    syncLocation();
  });
}
feature.addEventListener('click', (event) => {
  if (!plainClick(event)) return;
  event.preventDefault();
  openProject(visible[active]);
});
$('#previous').addEventListener('click', () => select(active - 1));
$('#forward').addEventListener('click', () => select(active + 1));
$('#slider').addEventListener('wheel', filmstrip.wheel, { passive: false });
archive.addEventListener('wheel', settleView, { capture: true, passive: true });
window.addEventListener('resize', settleView);
archive.addEventListener('keydown', event => {
  if (mode !== 'slider' || bio.open || currentProject || event.altKey || event.metaKey || event.ctrlKey) return;
  if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    select(active + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1));
  }
});
$('[data-about]').addEventListener('click', (event) => {
  if (!plainClick(event)) return;
  event.preventDefault();
  history.pushState({ archiveOverlay: true, category }, '', '/bio/');
  syncLocation();
});
$('.bio-wordmark').addEventListener('click', event => {
  if (!plainClick(event)) return;
  event.preventDefault();
  if (category === 'all') returnToArchive();
  else {
    history.replaceState(null, '', '/');
    syncLocation();
  }
});
bio.addEventListener('cancel', event => { event.preventDefault(); returnToArchive(); });
bio.addEventListener('click', event => { if (event.target === bio) returnToArchive(); });
$('.resume-trigger').addEventListener('click', () => {
  const pages = $('.resume-pages');
  if (!pages.children.length) {
    for (let page = 1; page <= 3; page++) {
      const image = new Image(1556, 2200);
      image.alt = 'Страница ' + page + ' из 3';
      image.loading = 'lazy';
      image.src = '/media/resume/34e05672/page-' + page + '.jpg';
      pages.append(image);
    }
  }
  resume.showModal();
  pages.scrollTop = 0;
});
$('.resume-close').addEventListener('click', () => resume.close());
window.addEventListener('popstate', syncLocation);
isPhone.addEventListener('change', () => { if (isPhone.matches) showMode('slider', false); });
window.addEventListener('hashchange', syncLocation);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && mode === 'slider') filmstrip.refresh();
});
reducedMotion.addEventListener('change', () => renderFeature(false));

syncLocation();
showMode(mode, false);
if (!sessionStorage.getItem('portfolio-intro') && !reducedMotion.matches && !currentProject && !bio.open) {
  sessionStorage.setItem('portfolio-intro', 'seen');
  const intro = $('.intro');
  intro.hidden = false;
  archive.dataset.intro = 'waiting';
  filmstrip.setPreviewsPaused(true);
  const counter = $('.intro-count');
  let loaded = 0;
  $('.intro-total').textContent = '/' + format(visible.length);
  const prepared = filmstrip.preload(visible, () => {
    counter.textContent = format(++loaded);
  });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  Promise.all([wait(380), Promise.race([prepared, wait(1250)])]).then(() => {
    archive.dataset.intro = 'revealing';
    intro.addEventListener('animationend', event => {
      if (event.target !== intro) return;
      intro.hidden = true;
      delete archive.dataset.intro;
      if (!currentProject && !bio.open) filmstrip.setPreviewsPaused(false);
    });
    if (mode === 'slider' && !currentProject && !reducedMotion.matches) filmstrip.revealIntro();
  });
}
