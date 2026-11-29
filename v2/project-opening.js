import { mediaRevealProgress } from './film-renderer.js?v=2292429b';

const ease = 'cubic-bezier(.6, 0, .1, 1)';
const openingDuration = 2500;
const exitDuration = 2000;
const returnDuration = 1500;
const wordmarkReturnBaselineDuration = 750;
const mix = (from, to, progress) => from + (to - from) * progress;

function openingProgress(time) {
  if (time >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 16; i++) {
    const t = (low + high) / 2;
    const x = 1.8 * t * (1 - t) ** 2 + .3 * t ** 2 * (1 - t) + t ** 3;
    if (x < time) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  return t ** 2 * (3 - 2 * t);
}

function mediaReady(media) {
  return media instanceof HTMLVideoElement
    ? media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && media.videoWidth > 0
    : Boolean(media?.complete && media.naturalWidth);
}

function drawFlat(context, box, media, reveal) {
  const { image, x, y, width, height, zoom, tint, color, coverX, coverY } = box;
  context.fillStyle = 'rgb(' + color.join(' ') + ')';
  context.fillRect(x, y, width, height);
  if (image.naturalWidth && tint < 1) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const cropWidth = width / scale * zoom;
    const cropHeight = height / scale * zoom;
    context.drawImage(image,
      (image.naturalWidth - cropWidth) * coverX, (image.naturalHeight - cropHeight) * coverY,
      cropWidth, cropHeight, x, y, width, height);
  }
  if (media && reveal > 0) {
    const naturalWidth = media.videoWidth || media.naturalWidth;
    const naturalHeight = media.videoHeight || media.naturalHeight;
    const scale = Math.min(width / naturalWidth, height / naturalHeight);
    const fittedWidth = naturalWidth * scale;
    const fittedHeight = naturalHeight * scale;
    context.globalAlpha = reveal;
    context.fillStyle = '#000';
    context.fillRect(x, y, width, height);
    context.drawImage(media, x + (width - fittedWidth) / 2, y + (height - fittedHeight) / 2, fittedWidth, fittedHeight);
    context.globalAlpha = 1;
  }
}

function animateWordmark(wordmark, galleryWordmark, returning) {
  const layoutBounds = wordmark.parentElement.getBoundingClientRect();
  const timing = { duration: returning ? returnDuration : exitDuration, easing: ease, fill: 'both' };
  const animate = (element, galleryPose, playerPose, options = timing) =>
    element.animate(returning ? [playerPose, galleryPose] : [galleryPose, playerPose], options);

  function measure(part) {
    const box = part.getBoundingClientRect();
    const style = getComputedStyle(part);
    const width = parseFloat(style.width);
    if (!box.width || !box.height || !width) return null;
    return {
      type: {
        left: (box.left - layoutBounds.left) + 'px',
        fontSize: style.fontSize,
        letterSpacing: style.letterSpacing,
        transform: `scaleX(${box.width / width})`,
      },
      baseline: { bottom: (layoutBounds.bottom - box.bottom) + 'px' },
    };
  }

  const galleryParts = [...galleryWordmark.children].map(measure);
  const playerParts = [...wordmark.children].map(measure);
  if (galleryParts.length !== playerParts.length || [...galleryParts, ...playerParts].some(pose => !pose)) return null;

  const style = getComputedStyle(wordmark);
  const overlay = wordmark.cloneNode(true);
  overlay.className = 'project-opening-wordmark';
  wordmark.after(overlay);

  [...overlay.children].forEach((part, index) => {
    const from = galleryParts[index];
    const to = playerParts[index];
    // Lay out glyphs at their actual size throughout the transition.
    animate(part, from.type, to.type);
    // Settle on the gallery baseline before the logo finishes growing.
    animate(part, from.baseline, to.baseline,
      returning ? { ...timing, duration: wordmarkReturnBaselineDuration } : timing);
  });
  animate(overlay, { color: '#000', opacity: 1 }, { color: style.color, opacity: style.opacity });

  return () => overlay.remove();
}

export function startProjectTransition({
  archive, dialog, frames, projectId, lendSurface,
  firstFrame = null, returning = false, onComplete = null,
}) {
  const selected = frames.find(frame => frame.id === projectId);
  if (!selected?.image.complete || !selected.image.naturalWidth) return null;
  const layout = dialog.firstElementChild;
  const mediaBox = dialog.querySelector('[data-media]');
  const media = mediaBox.firstElementChild;
  const target = mediaBox.getBoundingClientRect();
  const width = layout.clientWidth;
  const height = layout.clientHeight;
  if (!width || !height) return null;

  const { canvas, renderer, context, restore } = lendSurface();
  if (!renderer && !context) {
    restore();
    return null;
  }
  const ratio = Math.min(devicePixelRatio, 2);
  const drawingWidth = Math.round(width * ratio);
  const drawingHeight = Math.round(height * ratio);
  if (canvas.width !== drawingWidth || canvas.height !== drawingHeight) {
    canvas.width = drawingWidth;
    canvas.height = drawingHeight;
  }
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);

  const archiveState = returning ? 'is-returning-project' : 'is-opening-project';
  const dialogState = returning ? 'is-returning' : 'is-entering';
  if (returning) {
    mediaBox.style.setProperty('--return-scrim', getComputedStyle(mediaBox, '::after').opacity);
    if (media instanceof HTMLVideoElement) media.pause();
    layout.inert = true;
  }
  canvas.classList.add('project-opening-canvas');
  layout.append(canvas);
  archive.classList.add(archiveState);
  dialog.classList.add(dialogState);
  const stopLogo = animateWordmark(dialog.querySelector('.project-player__wordmark'), archive.querySelector('.wordmark'), returning);
  const selectedCenter = selected.x + selected.width / 2;
  const neighbors = frames.filter(frame => frame !== selected);
  let raf;
  let stopped = false;
  let videoStart = firstFrame;
  const started = performance.now();
  const changes = new MutationObserver(() => {
    if (!returning && layout.classList.contains('has-info')) stop();
  });

  function draw(box, source, reveal = 0) {
    if (renderer) renderer.draw(box.image, box, box.movement, box.tint, box.color, box.zoom, source, reveal);
    else drawFlat(context, box, source, reveal);
  }

  function paint(time) {
    const elapsed = Math.max(0, time - started);
    const expand = returning ? 1 - openingProgress(elapsed / returnDuration) : openingProgress(elapsed / openingDuration);
    const exit = returning ? expand : openingProgress(elapsed / exitDuration);
    const source = mediaReady(media) ? media : null;
    if (videoStart === null && source) videoStart = time;
    const reveal = returning ? 1 - mediaRevealProgress(elapsed)
      : videoStart === null ? 0 : mediaRevealProgress(time - videoStart);
    if (renderer) renderer.begin(width, height);
    else context.clearRect(0, 0, width, height);
    for (const frame of neighbors) {
      const follows = Number.isInteger(selected.slot)
        ? frame.slot > selected.slot : frame.x + frame.width / 2 > selectedCenter;
      const direction = follows ? 1 : -1;
      draw({
        ...frame,
        x: mix(frame.x, width / 2 + direction * width / 1.3 - frame.width / 2, exit),
        zoom: mix(frame.zoom, .002, exit),
        movement: frame.movement * (1 - exit),
      });
    }
    const box = {
      ...selected,
      x: mix(selected.x, target.left, expand),
      y: mix(selected.y, target.top, expand),
      width: mix(selected.width, target.width, expand),
      height: mix(selected.height, target.height, expand),
      coverX: mix(selected.coverX, .5, expand),
      coverY: mix(selected.coverY, .5, expand),
      zoom: mix(selected.zoom, 1, expand),
      movement: selected.movement * (1 - expand),
      tint: selected.tint * (1 - expand),
    };
    draw(box, source, source ? reveal : 0);
    mediaBox.style.setProperty('--opening-inset', [
      Math.max(0, box.y - target.top),
      Math.max(0, target.right - box.x - box.width),
      Math.max(0, target.bottom - box.y - box.height),
      Math.max(0, box.x - target.left),
    ].map(value => value + 'px').join(' '));

    const done = returning ? elapsed >= returnDuration : elapsed >= openingDuration && (videoStart === null || reveal === 1);
    if (done) stop();
    else raf = requestAnimationFrame(paint);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', stop);
    canvas.removeEventListener('webglcontextlost', stop);
    changes.disconnect();
    canvas.classList.remove('project-opening-canvas');
    restore();
    mediaBox.style.removeProperty('--opening-inset');
    mediaBox.style.removeProperty('--return-scrim');
    if (returning) layout.inert = false;
    stopLogo?.();
    archive.classList.remove(archiveState);
    dialog.classList.remove(dialogState);
    onComplete?.();
  }

  window.addEventListener('resize', stop);
  canvas.addEventListener('webglcontextlost', stop);
  changes.observe(layout, { attributes: true, attributeFilter: ['class'] });
  paint(started);
  return stop;
}
