import { createFilmRenderer, mediaRevealProgress } from './film-renderer.js?v=2292429b';

// A one-dimensional gallery with a wide lens at the viewing axis.
export function createFilmstrip(canvas, { onSelect, onOpen, onHover, onColor, reducedMotion }) {
  const renderer = createFilmRenderer(canvas);
  const ctx = renderer ? null : canvas.getContext('2d');
  canvas.dataset.renderer = renderer ? 'webgl' : 'canvas2d';
  const palette = new Map();
  let filter = 'all';
  let filterStart = 0;
  let filterFrom = new Map();
  const enabled = index => filter === 'all' || items[index].collection === filter;
  const defaultColor = [180, 180, 180];
  function colorOf(item, image) {
    if (!image.complete || !image.naturalWidth) return defaultColor;
    if (palette.has(item.id)) return palette.get(item.id);
    const sample = document.createElement('canvas');
    sample.width = 1;
    sample.height = 1;
    const sampling = sample.getContext('2d', { willReadFrequently: true });
    sampling.drawImage(image, Math.floor(image.naturalWidth / 2), Math.floor(image.naturalHeight / 2), 1, 1, 0, 0, 1, 1);
    const color = Array.from(sampling.getImageData(0, 0, 1, 1).data.slice(0, 3));
    palette.set(item.id, color);
    onColor(item.id, color);
    return color;
  }

  function exclusion(index, duration) {
    if (!filterStart || reducedMotion.matches) return enabled(index) ? 0 : 1;
    const elapsed = Math.min(1, (performance.now() - filterStart) / duration);
    const initial = filterFrom.get(items[index].id) ?? 0;
    const end = enabled(index) ? 0 : 1;
    return initial + (end - initial) * (1 - Math.pow(1 - elapsed, 6));
  }
  const posters = new Map();
  let items = [];
  let position = 0;
  let target = 0;
  let raf = 0;
  let opening = false;
  let lastTime = 0;
  let snapTimer;
  let boxes = [];
  let lastSelected = 0;
  let gesture = null;
  let wheelMoving = false;
  let hoverIndex = -1;
  let previewTimer;
  let preview = null;
  let mobilePreviewIndex = -1;
  let previewsPaused = false;
  let suppressClick = false;
  let morph = 0;
  let morphFrom = 0;
  let morphTo = 0;
  let morphStart = null;
  let morphResolve;
  let listCenter = 0;
  let introStart = null;
  const introDuration = 960;
  const morphDuration = 1500;

  function toList(next, instant = false) {
    clearHover();
    const value = next ? 1 : 0;
    morphResolve?.();
    morphResolve = null;
    listCenter = lastSelected;
    go(listCenter);
    if (instant || reducedMotion.matches) {
      morph = value;
      morphStart = null;
      schedule();
      return Promise.resolve();
    }
    morphFrom = morph;
    morphTo = value;
    morphStart = performance.now();
    schedule();
    return new Promise(resolve => { morphResolve = resolve; });
  }

  const wrap = (value) => ((value % items.length) + items.length) % items.length;
  const mobile = () => matchMedia('(max-width: 599px)').matches;
  const desktopCardWidth = width => Math.max(1, (width / 6 - 15) * 1.1);
  const stride = () => mobile() ? canvas.clientHeight : desktopCardWidth(canvas.clientWidth) + 10;
  const movementAt = width => mobile() || reducedMotion.matches ? 0
    : -(target - position) * stride() / width * (wheelMoving ? .4 : .75) * (1 - morph);

  function schedule() {
    if (!raf && !opening) raf = requestAnimationFrame(tick);
  }

  function imageFor(work) {
    const source = (mobile() ? work.mobileCover : undefined) || work.cover || work.clips[0].poster;
    if (!posters.has(source)) {
      const image = new Image();
      image.decoding = 'async';
      image.addEventListener('load', schedule, { once: true });
      image.src = source;
      posters.set(source, image);
    }
    return posters.get(source);
  }

  function preload(works, onProgress) {
    return Promise.all(works.map(work => imageFor(work).decode().catch(() => {}).then(onProgress)));
  }

  function revealIntro() {
    if (mobile()) return;
    introStart = performance.now();
    schedule();
  }

  function drawPoster(image, box, movement, tint, color, zoom, motion, reveal) {
    if (renderer) {
      renderer.draw(image, box, movement, tint, color, zoom, motion, reveal);
      return;
    }
    const { x, y, width, height, coverX, coverY } = box;
    const bend = Math.min(.36, Math.abs(movement));
    if (tint >= .998 || !image.complete || !image.naturalWidth) {
      ctx.fillStyle = tint ? 'rgb(' + color.join(' ') + ')' : '#eee';
      ctx.fillRect(x, y, width, height);
      return;
    }
    const ratio = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const crop = Math.max(.002, zoom * (1 - tint));
    const sourceWidth = width / ratio * crop;
    const sourceHeight = height / ratio * crop;
    const sx = (image.naturalWidth - sourceWidth) * coverX;
    const sy = (image.naturalHeight - sourceHeight) * coverY;
    if (bend < .02) {
      ctx.drawImage(image, sx, sy, sourceWidth, sourceHeight, x, y, width, height);
    } else {
      // Keep the software fallback at one sample per physical pixel.
      const steps = Math.max(24, Math.ceil(height * Math.min(devicePixelRatio, 2)));
      for (let row = 0; row < steps; row++) {
        const wave = Math.sin(Math.PI * (row + .5) / steps);
        const shift = wave * width * bend;
        const left = x + shift;
        const stripWidth = width - shift * .63;
        ctx.drawImage(image, sx, sy + sourceHeight * row / steps, sourceWidth, sourceHeight / steps,
          left, y + height * row / steps, stripWidth, height / steps + .4);
      }
    }
    if (tint > 0) {
      ctx.fillStyle = 'rgb(' + color.join(' ') + ' / ' + tint + ')';
      ctx.fillRect(x, y, width, height);
    }
  }

  function paint(time) {
    if (!ctx && !renderer) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    if (renderer) renderer.begin(width, height);
    else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    }
    boxes = [];
    if (!items.length) return;
    const isMobile = mobile();
    const introProgress = introStart === null ? 1 : Math.min(1, Math.max(0, (time - introStart) / introDuration));
    const introScale = 1 - .93 * (1 - introProgress) ** 3;
    const base = Math.round(position);
    const radius = Math.min(isMobile ? 2 : 5, Math.floor(items.length / 2));
    for (let step = -radius; step <= radius; step++) {
      // Show the even tie once, so compact filtered selections don't double a tile.
      if (step === -radius && items.length % 2 === 0 && radius * 2 === items.length) continue;
      const ordinal = base + step;
      const index = wrap(ordinal);
      const distance = ordinal - position;
      const hidden = exclusion(index, 1500);
      const baseWidth = desktopCardWidth(width);
      const baseHeight = baseWidth / 1.5;
      const cardWidth = isMobile ? width + 80 : baseWidth * (1 - hidden * .5) * introScale;
      const cardHeight = isMobile ? height : baseHeight * (1 - hidden * .5) * introScale;
      const centerX = width * .5 + (isMobile ? 0 : distance * (baseWidth + 10) * introScale);
      const offset = (index % 2 ? -1 : 1) * (((index * 37 + 19) % 101) / 100 * 2.5) * baseHeight * hidden;
      const centerY = isMobile ? height * (.5 + distance) : height * .5 + offset;
      const compactWidth = Math.max(70, width / 12 - 12.5);
      const listWidth = compactWidth * (enabled(index) ? 1 : .8);
      const listHeight = listWidth / 1.5;
      const listY = height * .5 + (index - listCenter) * (compactWidth / 1.5 + 20);
      const layer = (horizontal, vertical) => horizontal + (vertical - horizontal) * morph;
      const box = {
        index, distance,
        coverX: (isMobile ? items[index].mobileCoverX : undefined) ?? items[index].coverX ?? .5,
        coverY: items[index].coverY ?? .5,
        x: layer(centerX - cardWidth / 2, width * .5 - listWidth / 2),
        y: layer(centerY - cardHeight / 2, listY - listHeight / 2),
        width: layer(cardWidth, listWidth),
        height: layer(cardHeight, listHeight),
        zoom: isMobile ? 1 : layer(.85, 1 / 1.14),
      };
      if (box.x + box.width < 0 || box.x > width || box.y + box.height < 0 || box.y > height) continue;
      boxes.push(box);
    }
    boxes.sort((a, b) => Math.abs(b.distance) - Math.abs(a.distance));
    for (const box of boxes) {
      const movement = movementAt(width);
      const item = items[box.index];
      const image = imageFor(item);
      const color = colorOf(item, image);
      const motion = preview?.index === box.index && !preview.inline && preview.media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        ? preview.media : null;
      if (motion && preview.firstFrame === null) preview.firstFrame = time;
      const reveal = motion ? mediaRevealProgress(time - preview.firstFrame) : 0;
      drawPoster(image, box, movement, exclusion(box.index, enabled(box.index) ? 1000 : 500),
        color, box.zoom, motion, reveal);
    }
  }

  function tick(time) {
    raf = 0;
    const frames = lastTime ? Math.min(3, (time - lastTime) / (1000 / 60)) : 1;
    lastTime = time;
    if (morphStart !== null) {
      const progress = Math.min(1, (time - morphStart) / morphDuration);
      const ease = 1 - Math.pow(1 - Math.max(0, progress), 4);
      morph = morphFrom + (morphTo - morphFrom) * ease;
      if (progress === 1) {
        morphStart = null;
        morphResolve?.();
        morphResolve = null;
      }
    }
    const delta = target - position;
    position = Math.abs(delta) < .001 || reducedMotion.matches
      ? target : position + delta * (1 - Math.pow(mobile() ? .85 : .90, frames));
    paint(time);
    if (items.length) {
      const index = wrap(Math.round(position));
      if (enabled(index) && index !== lastSelected) {
        lastSelected = index;
        onSelect(index);
      }
    }
    if (filterStart && time - filterStart >= 1500) filterStart = 0;
    syncMobilePreview();
    if (introStart !== null && time - introStart >= introDuration) introStart = null;
    if (position !== target || morphStart !== null || introStart !== null ||
      filterStart || (preview && !preview.inline && !preview.media.paused)) schedule();
    else lastTime = 0;
  }

  function snap() {
    clearTimeout(snapTimer);
    wheelMoving = false;
    if (!items.length) return;
    const center = Math.round(target);
    target = center;
    for (let offset = 0; offset < items.length && !enabled(wrap(target)); offset++) {
      target = center + (offset % 2 ? -1 : 1) * Math.ceil((offset + 1) / 2);
    }
    schedule();
  }

  function setItems(next, index, category) {
    clearHover();
    clearTimeout(snapTimer);
    if (items === next && filter !== category) {
      filterFrom = new Map(items.map((item, i) => [item.id, exclusion(i, 1500)]));
      filterStart = reducedMotion.matches ? 0 : performance.now();
      filter = category;
      go(index);
    } else {
      filter = category;
      filterStart = 0;
      position = index;
      target = index;
    }
    items = next;
    lastSelected = index;
    schedule();
  }

  function go(index, immediate = false) {
    if (!items.length) return;
    clearTimeout(snapTimer);
    const center = Math.round(position);
    const difference = wrap(index - center + Math.floor(items.length / 2)) - Math.floor(items.length / 2);
    target = immediate || reducedMotion.matches ? index : center + difference;
    if (immediate) {
      position = target;
      lastSelected = index;
    }
    schedule();
  }

  function wheel(event) {
    if (!items.length || mobile() || event.ctrlKey || event.target.closest('.rail-controls')) return;
    const delta = event.deltaX + event.deltaY;
    if (!delta) return;
    event.preventDefault();
    const pixel = event.deltaMode ? delta * 15 : delta;
    wheelMoving = true;
    target += pixel / Math.max(1, stride());
    clearHover();
    if (reducedMotion.matches) snap();
    else {
      clearTimeout(snapTimer);
      snapTimer = setTimeout(snap, 150);
      schedule();
    }
  }

  function pointerAxis(event) {
    return mobile() ? event.clientY : event.clientX;
  }

  function hit(event) {
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    return boxes.findLast(cell => x >= cell.x && x <= cell.x + cell.width && y >= cell.y && y <= cell.y + cell.height);
  }

  function clearHover() {
    stopPreview();
    canvas.classList.remove('over-project');
    hoverIndex = -1;
    onHover?.(null);
  }

  function stopPreview() {
    clearTimeout(previewTimer);
    mobilePreviewIndex = -1;
    if (!preview) return;
    const { media } = preview;
    preview = null;
    media.pause();
    media.removeAttribute('src');
    media.load();
    media.remove();
  }

  function mobilePreviewCandidate() {
    if (!mobile() || !items.length || opening || previewsPaused || document.hidden || gesture ||
      reducedMotion.matches || morph || morphStart !== null || position !== target || !Number.isInteger(position)) return -1;
    const index = wrap(position);
    return enabled(index) ? index : -1;
  }

  function syncMobilePreview() {
    const index = mobilePreviewCandidate();
    if (index === mobilePreviewIndex) return;
    if (index < 0) {
      stopPreview();
      return;
    }
    cuePreview(index, true);
  }

  function setPreviewsPaused(paused) {
    if (previewsPaused === paused) return;
    previewsPaused = paused;
    if (paused) clearHover();
    else schedule();
  }

  function cuePreview(index, inline = false) {
    stopPreview();
    const work = items[index];
    const clip = work.clips[inline ? work.mobilePreviewClip ?? 0 : 0];
    if (inline) mobilePreviewIndex = index;
    if ((!inline && !renderer) || reducedMotion.matches || clip?.type !== 'video') return;
    previewTimer = setTimeout(() => {
      const selected = inline ? mobilePreviewCandidate() : hoverIndex;
      if (index !== selected || !enabled(index) || previewsPaused || document.hidden) return;
      const media = document.createElement('video');
      media.playsInline = true;
      media.defaultMuted = true;
      media.muted = true;
      media.loop = true;
      media.src = (inline && work.mobilePreviewSrc) || clip.src;
      preview = { index, media, inline, firstFrame: null };
      if (inline) {
        media.className = 'mobile-gallery-preview';
        media.setAttribute('aria-hidden', 'true');
        media.style.objectPosition = `${(work.mobileCoverX ?? work.coverX ?? .5) * 100}% ${(work.coverY ?? .5) * 100}%`;
        canvas.after(media);
        media.addEventListener('playing', () => {
          if (preview?.media === media) media.classList.add('is-visible');
        }, { once: true });
      } else media.addEventListener('loadeddata', schedule, { once: true });
      media.play().then(() => { if (!inline) schedule(); }, () => {
        if (inline && preview?.media === media) {
          stopPreview();
          mobilePreviewIndex = index;
        }
      });
    }, inline ? 1000 : 180);
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    gesture = { start: pointerAxis(event), position, dragged: false };
    canvas.setPointerCapture(event.pointerId);
    if (mobile()) schedule();
  });
  canvas.addEventListener('pointermove', event => {
    if (!gesture) {
      if (mobile() || event.pointerType === 'touch') return;
      const box = hit(event);
      if (box && enabled(box.index)) {
        if (box.index !== hoverIndex) {
          hoverIndex = box.index;
          canvas.classList.add('over-project');
          onHover?.(items[box.index], bounds(box.index));
          cuePreview(box.index);
        }
      } else if (hoverIndex >= 0) clearHover();
      return;
    }
    const travel = pointerAxis(event) - gesture.start;
    if (Math.abs(travel) < 6 && !gesture.dragged) return;
    gesture.dragged = true;
    clearHover();
    clearTimeout(snapTimer);
    target = gesture.position - travel * (mobile() ? 3 : 1.5) / Math.max(1, stride());
    schedule();
  });
  const release = () => {
    if (gesture?.dragged) {
      suppressClick = true;
      snap();
      setTimeout(() => { suppressClick = false; }, 180);
    }
    gesture = null;
    if (mobile()) schedule();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (!mobile()) clearHover(); });
  canvas.addEventListener('click', event => {
    if (suppressClick) return;
    const box = hit(event);
    if (box && enabled(box.index)) {
      const playingPreview = preview?.index === box.index && !preview.inline ? preview : null;
      if (playingPreview) preview = null;
      clearHover();
      onOpen(box.index, playingPreview);
    }
  });

  new ResizeObserver(schedule).observe(canvas);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearHover();
    else schedule();
  });
  reducedMotion.addEventListener('change', () => {
    clearHover();
    schedule();
  });

  function bounds(index) {
    const box = boxes.find(item => item.index === index);
    if (!box) return null;
    const r = canvas.getBoundingClientRect();
    return { left: r.left + box.x, top: r.top + box.y, width: box.width, height: box.height };
  }

  function snapshot({ repaint = false } = {}) {
    if (repaint) paint(performance.now());
    const viewport = canvas.getBoundingClientRect();
    return boxes.map(box => {
      const item = items[box.index];
      const image = imageFor(item);
      return {
        id: item.id,
        image,
        x: viewport.left + box.x,
        y: viewport.top + box.y,
        width: box.width,
        height: box.height,
        coverX: box.coverX,
        coverY: box.coverY,
        movement: movementAt(viewport.width),
        tint: exclusion(box.index, enabled(box.index) ? 1000 : 500),
        color: colorOf(item, image),
        zoom: box.zoom,
      };
    });
  }

  function lendSurface() {
    const parent = canvas.parentNode;
    const next = canvas.nextSibling;
    opening = true;
    cancelAnimationFrame(raf);
    raf = 0;
    return {
      canvas, renderer, context: ctx,
      restore() {
        parent.insertBefore(canvas, next);
        opening = false;
        schedule();
      },
    };
  }

  return { setItems, go, wheel, bounds, snapshot, lendSurface, toList, preload, revealIntro, setPreviewsPaused, sample: colorOf, refresh: schedule };
}
