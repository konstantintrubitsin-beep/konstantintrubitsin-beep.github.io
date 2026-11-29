export function createReferenceList({ list, onSelect }) {
  const section = list.closest('.list');
  const strip = section.querySelector('.list-strip');
  let active = false;
  let selected = null;
  let wheelDelta = 0;

  function positionTiles() {
    const tiles = [...strip.children];
    const center = Math.max(0, tiles.findIndex(tile => tile.dataset.project === selected));
    tiles.forEach((tile, index) => tile.style.setProperty('--list-distance', index - center));
  }

  function collapse() {
    section.removeAttribute('data-preview-engaged');
  }

  function selectRow(row, source) {
    if (!active || !row || row.closest('[inert]')) return;
    section.toggleAttribute('data-preview-engaged', source === 'row');
    list.querySelector('.is-wheel-selected')?.classList.remove('is-wheel-selected');
    if (source === 'wheel') row.classList.add('is-wheel-selected');
    const id = row.dataset.project;
    if (selected === id) return;
    selected = id;
    positionTiles();
    onSelect(id);
  }

  function refresh(activeId) {
    selected = activeId;
    wheelDelta = 0;
    list.querySelector('.is-wheel-selected')?.classList.remove('is-wheel-selected');
    collapse();
    positionTiles();
  }

  function setMode(isList, activeId) {
    active = isList;
    refresh(activeId);
  }

  list.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') selectRow(event.target.closest('.work-row'), 'row');
  });
  section.addEventListener('pointerleave', collapse);
  list.addEventListener('focusin', event => selectRow(event.target.closest('.work-row'), 'row'));
  list.addEventListener('focusout', event => {
    if (!list.contains(event.relatedTarget) && !section.matches(':hover')) collapse();
  });

  section.addEventListener('wheel', event => {
    if (!active || event.ctrlKey) return;
    if (list.contains(event.target) && list.scrollHeight > list.clientHeight) return;
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (!delta) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? section.clientHeight : 1;
    if (wheelDelta && Math.sign(wheelDelta) !== Math.sign(delta)) wheelDelta = 0;
    wheelDelta += delta * unit;
    const step = 72;
    const offset = Math.trunc(wheelDelta / step);
    if (!offset) return;
    wheelDelta %= step;
    const rows = [...list.querySelectorAll('li:not([inert]) .work-row')];
    const current = Math.max(0, rows.findIndex(row => row.dataset.project === selected));
    const next = Math.min(rows.length - 1, Math.max(0, current + offset));
    selectRow(rows[next], 'wheel');
  }, { passive: false });

  return { refresh, setMode };
}
