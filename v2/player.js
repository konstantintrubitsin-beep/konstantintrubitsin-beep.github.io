import { wordmark } from './wordmark.js';

const markup = `
  <div class="project-player__layout" tabindex="-1">
    <div class="project-player__stage">
      <div class="project-player__media" data-media></div>
      <div class="project-player__playhead" data-playhead aria-hidden="true" hidden></div>
      <header class="project-player__header">
        <button type="button" data-back>Главная</button>
        <button type="button" data-mute aria-pressed="false">Включить звук</button>
        <output class="project-player__time-summary" data-summary aria-hidden="true">00:00 / 00:00</output>
      </header>
      <div class="project-player__timeline" data-timeline>
        <output data-current aria-live="off" aria-label="Текущее время">00:00</output>
        <input data-seek type="range" min="0" max="1" step="any" value="0" aria-label="Перемотка">
        <output data-duration aria-live="off" aria-label="Длительность">00:00</output>
      </div>
      <button type="button" data-play>Смотреть</button>
      <p class="project-player__status" data-status role="status" hidden></p>
      <button type="button" class="project-player__retry" data-retry hidden>Повторить</button>
    </div>
    <div class="project-player__wordmark" aria-hidden="true">
      ${wordmark}
    </div>
    <button type="button" data-info aria-controls="project-player-info" aria-expanded="false">О проекте</button>
    <div class="project-player__quick-actions" data-quick-actions hidden></div>
    <section class="project-player__info" id="project-player-info" data-details inert aria-label="О проекте">
      <div class="project-player__info-content">
        <span class="project-player__category" data-category></span>
        <h2 id="project-player-title" data-title></h2>
        <a class="project-player__credit" data-credit target="_blank" rel="noreferrer" hidden></a>
        <dl data-meta></dl>
        <p data-description></p>
        <div class="project-player__clips" data-clips role="group" aria-label="Материалы проекта" hidden></div>
        <div class="project-player__extras" data-extras>
          <button type="button" data-captions aria-pressed="false" hidden>Субтитры</button>
          <button type="button" data-fullscreen aria-pressed="false">Весь экран</button>
          <button type="button" data-next>Следующий →</button>
        </div>
      </div>
    </section>
  </div>`;

function formatTime(seconds) {
  const value = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  const minutes = Math.floor(value / 60) % 60;
  const rest = String(value % 60).padStart(2, '0');
  return value >= 3600
    ? `${Math.floor(value / 3600)}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${String(minutes).padStart(2, '0')}:${rest}`;
}

export function createProjectPlayer({ onClose, onNext }) {
  const element = document.createElement('dialog');
  element.className = 'project-player';
  element.setAttribute('aria-labelledby', 'project-player-title');
  element.innerHTML = markup;

  const refs = Object.fromEntries([
    'back', 'category', 'title', 'info', 'next', 'media', 'playhead', 'status', 'retry', 'details',
    'meta', 'credit', 'description', 'timeline', 'current', 'seek', 'duration', 'summary', 'play', 'mute',
    'captions', 'fullscreen', 'clips', 'extras', 'quick-actions',
  ].map(key => [key, element.querySelector(`[data-${key}]`)]));
  let project;
  let media;
  let mediaDownload;
  let mediaObjectUrl;
  let clipIndex = 0;
  let muted = true;
  let captionsOn = false;
  let volumeAnimation;
  let swipeStart;
  let revealOnTouch = false;
  let dragPointer;
  let controlsTimer;
  let wheelTimer;
  let wheelTime;
  let waitingTimer;

  const video = () => media instanceof HTMLVideoElement ? media : null;
  const layout = element.firstElementChild;
  const stage = refs.media.parentElement;
  const phone = matchMedia('(max-width: 599px)');
  const hasFullscreen = () => document.fullscreenElement === layout;
  const hasNativeVideoFullscreen = () => Boolean(video()?.webkitDisplayingFullscreen);

  function setStatus(message, showRetry = false) {
    refs.status.textContent = message;
    refs.status.hidden = !message;
    layout.classList.toggle('has-status', Boolean(message));
    refs.retry.hidden = !showRetry;
  }

  function updateTime() {
    const clip = video();
    const canSeek = Boolean(clip && Number.isFinite(clip.duration) && clip.duration > 0);
    const time = canSeek ? clip.currentTime : 0;
    refs.seek.disabled = !canSeek;
    refs.seek.max = canSeek ? clip.duration : 1;
    refs.seek.value = time;
    const progress = canSeek ? time / clip.duration * 100 : 0;
    refs.seek.style.setProperty('--player-progress', `${progress}%`);
    refs.playhead.style.setProperty('--player-progress', `${progress}%`);
    refs.playhead.hidden = !canSeek;
    refs.current.value = formatTime(time);
    refs.duration.value = formatTime(canSeek ? clip.duration : 0);
    refs.summary.value = `${refs.current.value} / ${refs.duration.value}`;
    refs.seek.setAttribute('aria-valuetext', `${refs.current.value} из ${refs.duration.value}`);
  }

  function updatePlayback() {
    const clip = video();
    refs.play.textContent = clip?.paused ? 'Смотреть' : 'Пауза';
    const playing = Boolean(clip && !clip.paused && !clip.ended);
    if (playing && !layout.classList.contains('is-playing')) revealControls();
    layout.classList.toggle('is-playing', playing);
    if (!playing) {
      clearTimeout(controlsTimer);
      layout.classList.remove('is-idle');
    }
    refs.mute.textContent = muted ? 'Включить звук' : 'Выключить звук';
    refs.mute.setAttribute('aria-pressed', String(Boolean(clip && !muted)));
    refs.captions.setAttribute('aria-pressed', String(captionsOn));
    const full = hasFullscreen() || hasNativeVideoFullscreen();
    refs.fullscreen.setAttribute('aria-pressed', String(full));
    refs.fullscreen.textContent = full ? 'Выйти из полного экрана' : 'Весь экран';
  }

  function clearMedia() {
    const clip = video();
    mediaDownload?.controller.abort();
    mediaDownload = null;
    cancelAnimationFrame(volumeAnimation);
    clearTimeout(waitingTimer);
    clearTimeout(wheelTimer);
    wheelTime = undefined;
    layout.classList.remove('is-scrubbing');
    media = null;
    refs.media.replaceChildren();
    if (clip) {
      clip.pause();
      clip.removeAttribute('src');
      clip.load();
    }
    if (mediaObjectUrl) {
      URL.revokeObjectURL(mediaObjectUrl);
      mediaObjectUrl = null;
    }
  }

  async function play(clip) {
    if (mediaDownload) {
      mediaDownload.playWhenReady = true;
      return;
    }
    try {
      await clip.play();
    } catch (error) {
      if (clip !== media || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        setStatus('');
      } else {
        setStatus('Не удалось запустить видео.', true);
      }
      updatePlayback();
    }
  }

  async function loadCompleteVideo(clip, src, autoplay) {
    const download = { controller: new AbortController(), playWhenReady: autoplay };
    mediaDownload = download;
    try {
      const response = await fetch(src, { signal: download.controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const file = await response.blob();
      if (mediaDownload !== download) return;
      mediaDownload = null;
      mediaObjectUrl = URL.createObjectURL(file);
      clip.src = mediaObjectUrl;
      if (download.playWhenReady) void play(clip);
    } catch {
      if (download.controller.signal.aborted || clip !== media) return;
      mediaDownload = null;
      setStatus('Видео не загрузилось.', true);
    }
  }

  function selectClip(index, autoplay = true, preview = null) {
    const item = project?.clips[index];
    if (!item) return;
    clearMedia();
    clipIndex = index;
    const isVideo = item.type === 'video';
    const hasAudio = isVideo && item.hasAudio !== false;
    const browserMedia = preview || document.createElement(isVideo ? 'video' : 'img');
    media = browserMedia;
    setStatus('Загрузка');
    refs.timeline.hidden = !isVideo;
    refs.play.hidden = !isVideo;
    refs.mute.hidden = !hasAudio;
    refs.captions.hidden = !isVideo || !item.captions?.src;
    refs.fullscreen.hidden = !document.fullscreenEnabled && !media.webkitEnterFullscreen;

    for (const [i, button] of [...refs.clips.children].entries()) {
      button.setAttribute('aria-pressed', String(i === index));
    }

    function on(name, fn) {
      browserMedia.addEventListener(name, () => {
        if (browserMedia === media) fn();
      });
    }

    on('error', () => setStatus(isVideo ? 'Видео не загрузилось.' : 'Изображение не загрузилось.', true));
    if (isVideo) {
      browserMedia.playsInline = true;
      browserMedia.preload = 'metadata';
      browserMedia.muted = muted || !hasAudio;
      browserMedia.loop = false;
      browserMedia.setAttribute('aria-label', item.title || project.title + ', видео ' + (index + 1));
      const poster = index === 0 ? project.cover || item.poster : item.poster;
      if (poster) browserMedia.poster = poster;
      if (item.captions?.src) {
        const track = document.createElement('track');
        track.kind = 'captions';
        track.src = item.captions.src;
        track.srclang = item.captions.srclang || 'ru';
        track.label = item.captions.label || 'Субтитры';
        track.default = captionsOn;
        browserMedia.append(track);
      }
      for (const event of ['timeupdate', 'durationchange', 'loadedmetadata', 'seeked', 'ended']) {
        on(event, updateTime);
      }
      for (const event of ['play', 'pause', 'ended', 'volumechange', 'webkitbeginfullscreen', 'webkitendfullscreen']) {
        on(event, updatePlayback);
      }
      for (const event of ['loadeddata', 'canplay', 'playing']) on(event, () => {
        browserMedia.classList.add('has-frame');
        clearTimeout(waitingTimer);
        setStatus('');
      });
      on('waiting', () => {
        clearTimeout(waitingTimer);
        if (browserMedia.paused || browserMedia.seeking) return;
        waitingTimer = setTimeout(() => {
          if (browserMedia !== media || browserMedia.paused || browserMedia.seeking ||
            layout.classList.contains('is-scrubbing')) return;
          layout.classList.remove('is-idle');
          setStatus('Загрузка');
        }, 1500);
      });
      on('pause', () => {
        clearTimeout(waitingTimer);
        if (!browserMedia.error) setStatus('');
      });
    } else {
      browserMedia.alt = item.title || project.title;
      on('load', () => setStatus(''));
    }

    const loadComplete = !preview && isVideo && item.loadCompleteVideo;
    if (!preview && !loadComplete) browserMedia.src = item.src;
    refs.media.append(browserMedia);
    if (preview && browserMedia.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      browserMedia.classList.add('has-frame');
      setStatus('');
    }
    updateTime();
    updatePlayback();
    if (loadComplete) void loadCompleteVideo(browserMedia, item.src, autoplay);
    else if (isVideo && autoplay) void play(browserMedia);
  }

  function fillDetails(data, creditOnly) {
    const client = data.client || '';
    const clientInTitle = data.title === client || data.title.startsWith(client + ' ');
    refs.category.textContent = clientInTitle ? '' : client;
    refs.category.hidden = creditOnly || !refs.category.textContent;
    refs.title.textContent = data.title;
    refs.title.hidden = creditOnly;
    refs.credit.hidden = !creditOnly;
    refs.credit.textContent = creditOnly ? '@' + data.instagram : '';
    if (creditOnly) {
      refs.credit.href = 'https://www.instagram.com/' + encodeURIComponent(data.instagram) + '/';
    } else {
      refs.credit.removeAttribute('href');
    }
    const details = creditOnly ? [] : [
      ['Роль', data.role],
      ['Период', data.date],
      ['Формат', data.format],
    ].filter(([, value]) => value);
    refs.meta.hidden = !details.length;
    refs.meta.replaceChildren(...details.map(([label, value]) => {
      const group = document.createElement('div');
      const term = document.createElement('dt');
      const definition = document.createElement('dd');
      term.textContent = label;
      definition.textContent = value;
      group.append(term, definition);
      return group;
    }));
    refs.description.hidden = creditOnly || !data.description;
    refs.description.textContent = data.description || '';
  }

  function fillClipList(clips) {
    refs.clips.hidden = clips.length < 2;
    refs.clips.classList.toggle('is-numbered', clips.every(item => !item.title));
    refs.clips.replaceChildren(...clips.map((item, index) => {
      const button = document.createElement('button');
      const number = document.createElement('span');
      const label = document.createElement('span');
      button.type = 'button';
      number.textContent = String(index + 1).padStart(2, '0');
      number.setAttribute('aria-hidden', 'true');
      button.append(number);
      if (item.title) {
        label.textContent = item.title;
        button.append(label);
      } else {
        button.setAttribute('aria-label', (item.type === 'video' ? 'Видео ' : 'Кадр ') + (index + 1));
      }
      button.addEventListener('click', () => {
        if (phone.matches) setInfo(false);
        if (index !== clipIndex) {
          selectClip(index);
        } else if (phone.matches) {
          const clip = video();
          if (clip?.paused) void play(clip);
        }
      });
      return button;
    }));
  }

  function positionViewportControls() {
    const viewport = window.visualViewport;
    if (!viewport || !element.open) return;
    const rightInset = Math.max(0, layout.clientWidth - viewport.offsetLeft - viewport.width);
    layout.style.setProperty('--player-viewport-right', rightInset + 'px');
    layout.style.setProperty('--player-viewport-top', Math.max(0, viewport.offsetTop) + 'px');
    layout.classList.toggle('is-viewport-zoomed', viewport.scale > 1.01);
  }

  function setInfo(open) {
    if (!open && refs.details.contains(document.activeElement)) refs.info.focus({ preventScroll: true });
    refs.details.inert = !open;
    layout.classList.toggle('has-info', open);
    refs.info.textContent = open ? 'Закрыть' : 'О проекте';
    refs.info.setAttribute('aria-expanded', String(open));
    if (open) refs.details.scrollTop = 0;
    revealControls();
  }

  function togglePlayback() {
    const clip = video();
    if (!clip) return;
    if (!refs.details.inert) {
      setInfo(false);
      return;
    }
    if (clip.paused) void play(clip);
    else clip.pause();
  }

  function toggleMute() {
    const clip = video();
    if (!clip || refs.mute.hidden) return;
    muted = !muted;
    cancelAnimationFrame(volumeAnimation);
    if (phone.matches) {
      const wasPlaying = !clip.paused && !clip.ended;
      clip.volume = 1;
      clip.muted = muted;
      if (!muted && wasPlaying) void play(clip);
      updatePlayback();
      return;
    }
    if (clip.muted) clip.volume = 0;
    clip.muted = false;

    const from = clip.volume;
    const to = muted ? 0 : 1;
    const start = performance.now();
    const tick = now => {
      if (clip !== media) return;
      const progress = Math.min(1, (now - start) / 1000);
      clip.volume = from + (to - from) * (1 - (1 - progress) ** 6);
      if (progress < 1) volumeAnimation = requestAnimationFrame(tick);
      else {
        clip.muted = muted;
        clip.volume = 1;
      }
    };
    volumeAnimation = requestAnimationFrame(tick);
    updatePlayback();
  }

  async function toggleFullscreen() {
    try {
      if (hasFullscreen()) await document.exitFullscreen();
      else if (hasNativeVideoFullscreen()) video().webkitExitFullscreen();
      else if (document.fullscreenEnabled) await layout.requestFullscreen();
      else video()?.webkitEnterFullscreen?.();
    } catch {
      setStatus('Полноэкранный режим недоступен.');
    }
    updatePlayback();
  }

  function seekTo(time) {
    const clip = video();
    if (!clip || !Number.isFinite(clip.duration)) return;
    clip.currentTime = Math.max(0, Math.min(time, clip.duration));
    updateTime();
  }

  function handleKeyboard(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const onInput = event.target.matches('input, textarea, select, [contenteditable]');
    const onButton = event.target.matches('button');
    if (onInput) return;

    const clip = video();
    if (key === ' ' && !onButton && clip) togglePlayback();
    else if (key === 'm' && clip) toggleMute();
    else if (key === 'f' && !refs.fullscreen.hidden) void toggleFullscreen();
    else if (key === 'i' && !refs.info.hidden) setInfo(refs.details.inert);
    else if ((key === 'arrowleft' || key === 'arrowright') && clip) {
      revealControls();
      seekTo(clip.currentTime + (key === 'arrowleft' ? -10 : 10));
    }
    else return;
    event.preventDefault();
  }

  refs.back.addEventListener('click', () => onClose(project));
  refs.next.addEventListener('click', () => onNext(project));
  refs.info.addEventListener('click', () => setInfo(refs.details.inert));
  refs.retry.addEventListener('click', () => {
    (refs.info.hidden ? layout : refs.info).focus({ preventScroll: true });
    selectClip(clipIndex);
  });
  refs.play.addEventListener('click', togglePlayback);
  refs.mute.addEventListener('click', toggleMute);
  refs.seek.addEventListener('input', () => seekTo(Number(refs.seek.value)));
  function revealControls() {
    layout.classList.remove('is-idle');
    clearTimeout(controlsTimer);
    const clip = video();
    if (!clip || clip.paused || clip.ended || !refs.details.inert) return;
    controlsTimer = setTimeout(() => {
      if (clip === video() && !clip.paused && !clip.ended && refs.details.inert && refs.status.hidden &&
        !layout.classList.contains('is-scrubbing')) layout.classList.add('is-idle');
    }, phone.matches ? 2500 : 1500);
  }

  function seekFromPointer(event) {
    const clip = video();
    const bounds = layout.getBoundingClientRect();
    if (clip && bounds.width) seekTo((event.clientX - bounds.left) / bounds.width * clip.duration);
  }

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !refs.playhead.contains(event.target)) return;
    event.preventDefault();
    dragPointer = event.pointerId;
    stage.setPointerCapture(dragPointer);
    layout.classList.add('is-scrubbing');
    revealControls();
    seekFromPointer(event);
  });
  stage.addEventListener('pointermove', event => {
    if (!phone.matches) revealControls();
    if (event.pointerId === dragPointer) seekFromPointer(event);
  });
  stage.addEventListener('pointerup', event => {
    if (event.pointerId === dragPointer) seekFromPointer(event);
  });
  stage.addEventListener('lostpointercapture', () => {
    dragPointer = undefined;
    layout.classList.remove('is-scrubbing');
    revealControls();
  });
  stage.addEventListener('wheel', event => {
    const clip = video();
    if (phone.matches || event.ctrlKey || !clip || !Number.isFinite(clip.duration)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    const movement = (event.deltaY - event.deltaX) * unit * .1 / innerWidth;
    wheelTime = Math.max(0, Math.min((wheelTime ?? clip.currentTime) + movement * clip.duration, clip.duration));
    layout.classList.add('is-scrubbing');
    revealControls();
    seekTo(wheelTime);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTime = undefined;
      layout.classList.remove('is-scrubbing');
      revealControls();
    }, 1500);
  }, { passive: false });
  refs.fullscreen.addEventListener('click', toggleFullscreen);
  refs.captions.addEventListener('click', () => {
    const track = video()?.textTracks[0];
    if (!track) return;
    captionsOn = track.mode !== 'showing';
    track.mode = captionsOn ? 'showing' : 'disabled';
    updatePlayback();
  });
  layout.addEventListener('pointerdown', event => {
    revealOnTouch = phone.matches && event.pointerType === 'touch' && layout.classList.contains('is-idle');
  });
  layout.addEventListener('pointercancel', () => { revealOnTouch = false; });
  layout.addEventListener('click', event => {
    if (!phone.matches) return;
    if (event.detail > 0 && (revealOnTouch || layout.classList.contains('is-idle'))) {
      event.preventDefault();
      event.stopPropagation();
    }
    revealOnTouch = false;
    revealControls();
  }, true);
  refs.media.addEventListener('click', event => {
    if (event.target === video() && !swipeStart?.acted) togglePlayback();
  });
  refs.media.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') swipeStart = { x: event.clientX, y: event.clientY };
    else swipeStart = undefined;
  });
  refs.media.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch' || !swipeStart) return;
    const horizontal = event.clientX - swipeStart.x;
    const vertical = event.clientY - swipeStart.y;
    if (Math.abs(horizontal) < 64 || Math.abs(horizontal) < Math.abs(vertical) * 1.5) return;
    const index = clipIndex + (horizontal < 0 ? 1 : -1);
    if (!project?.clips[index]) return;
    swipeStart.acted = true;
    selectClip(index);
  });
  element.addEventListener('keydown', handleKeyboard);
  element.addEventListener('cancel', event => {
    event.preventDefault();
    if (hasFullscreen()) void toggleFullscreen();
    else onClose(project);
  });
  document.addEventListener('fullscreenchange', updatePlayback);
  window.visualViewport?.addEventListener('resize', positionViewportControls);
  window.visualViewport?.addEventListener('scroll', positionViewportControls);
  document.addEventListener('fullscreenchange', positionViewportControls);

  return {
    element,
    open(data, startIndex = 0, { autoplay = false, preview = null } = {}) {
      project = data;
      swipeStart = undefined;
      revealOnTouch = false;
      clearTimeout(controlsTimer);
      layout.classList.remove('is-idle');
      const fullInfo = data.clips.length > 1 || data.showInfo !== false;
      const creditOnly = !fullInfo && data.showCreditInfo === true && Boolean(data.instagram);
      const compactInfo = !fullInfo && (creditOnly || Boolean(data.role));
      fillDetails(data, creditOnly);
      fillClipList(data.clips);
      setInfo(false);
      refs.info.hidden = !fullInfo && !compactInfo;
      refs['quick-actions'].hidden = fullInfo;
      layout.classList.toggle('has-compact-info', compactInfo);
      const extrasContainer = fullInfo ? refs.meta.parentElement : refs['quick-actions'];
      if (refs.extras.parentElement !== extrasContainer) extrasContainer.append(refs.extras);
      if (!element.open) element.showModal();
      positionViewportControls();
      layout.focus({ preventScroll: true });
      element.scrollTop = 0;
      if (data.clips.length) selectClip(data.clips[startIndex] ? startIndex : 0, autoplay, preview);
      else {
        clearMedia();
        refs.timeline.hidden = true;
        refs.playhead.hidden = true;
        refs.play.hidden = true;
        refs.mute.hidden = true;
        refs.captions.hidden = true;
        refs.fullscreen.hidden = true;
        setStatus('В проекте пока нет материалов.');
      }
    },
    close() {
      clearTimeout(controlsTimer);
      if (hasFullscreen()) void document.exitFullscreen().catch(() => {});
      if (hasNativeVideoFullscreen()) video().webkitExitFullscreen();
      clearMedia();
      if (element.open) element.close();
      project = undefined;
    },
  };
}
