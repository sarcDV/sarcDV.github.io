// Reusable front-panel controls: vertical faders, rotary knobs, switches,
// LED toggles and a spring-loaded bender lever.

export function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const SVG = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function polar(cx, cy, r, deg) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function arcPath(cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Vertical fader. `onChange` receives a normalised 0..1 value.
 */
export function makeFader(opts) {
  const {
    label, value = 0, defaultNorm = 0.5, color = '#ded9c8',
    format = (n) => `${Math.round(n * 100)}%`, onChange = () => {}, title = '', param = '',
  } = opts;

  const root = h('div', 'fader-control');
  const fader = h('div', 'fader');
  fader.tabIndex = 0;
  fader.setAttribute('role', 'slider');
  fader.setAttribute('aria-label', label);
  if (param) fader.dataset.param = param;

  const track = h('div', 'fader-track');
  const cap = h('div', 'fader-cap');
  cap.style.setProperty('--cap', color);
  track.appendChild(cap);

  const lab = h('div', 'fader-label', label);
  const val = h('div', 'fader-value', '');
  fader.append(track, lab, val);
  root.appendChild(fader);
  root.title = title || label;

  let norm = clamp01(value);
  let change = onChange;
  let dragging = false;
  let startY = 0;
  let startNorm = 0;

  const render = () => {
    cap.style.bottom = `calc(${(norm * 100).toFixed(2)}% - 7px)`;
    fader.setAttribute('aria-valuenow', Math.round(norm * 100));
    fader.setAttribute('aria-valuetext', format(norm));
    val.textContent = format(norm);
  };

  const set = (n, fire = false) => {
    norm = clamp01(n);
    render();
    if (fire) change(norm);
  };

  fader.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    fader.focus();
    fader.setPointerCapture(e.pointerId);
    dragging = true;
    startY = e.clientY;
    const r = track.getBoundingClientRect();
    startNorm = 1 - (e.clientY - r.top) / r.height;
    set(startNorm, true);
    root.classList.add('dragging');
  });

  fader.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = track.getBoundingClientRect();
    if (e.shiftKey) set(startNorm + (startY - e.clientY) / 600, true);
    else set(1 - (e.clientY - r.top) / r.height, true);
  });

  const stop = () => {
    dragging = false;
    root.classList.remove('dragging');
  };
  fader.addEventListener('pointerup', stop);
  fader.addEventListener('pointercancel', stop);

  fader.addEventListener('wheel', (e) => {
    e.preventDefault();
    set(norm + (e.deltaY < 0 ? 1 : -1) * 0.015, true);
  }, { passive: false });

  fader.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.002 : 0.01;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(norm + step, true); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(norm - step, true); e.preventDefault(); }
    else if (e.key === 'Home') { set(0, true); e.preventDefault(); }
    else if (e.key === 'End') { set(1, true); e.preventDefault(); }
  });

  fader.addEventListener('dblclick', () => set(defaultNorm, true));

  render();

  return {
    el: root,
    setNorm: (n, fire = false) => set(n, fire),
    getNorm: () => norm,
    setOnChange: (fn) => { change = fn; },
  };
}

/**
 * Rotary knob. `onChange` receives a normalised 0..1 value.
 */
export function makeKnob(opts) {
  const {
    label, value = 0, defaultNorm = 0.5, color = '#ff6b1a',
    format = (n) => `${Math.round(n * 100)}%`, onChange = () => {}, param = '',
  } = opts;

  const root = h('div', 'knob-control');
  const knob = h('div', 'knob');
  knob.tabIndex = 0;
  knob.setAttribute('role', 'slider');
  knob.setAttribute('aria-label', label);
  if (param) knob.dataset.param = param;

  const svg = svgEl('svg', { viewBox: '0 0 64 64' });
  const track = svgEl('path', { d: arcPath(32, 32, 27, -135, 135), class: 'knob-track' });
  const arc = svgEl('path', { d: '', class: 'knob-arc' });
  arc.style.stroke = color;

  const body = svgEl('g', { class: 'knob-rot' });
  body.appendChild(svgEl('circle', { cx: 32, cy: 32, r: 19, class: 'knob-body' }));
  body.appendChild(svgEl('circle', { cx: 32, cy: 32, r: 19, class: 'knob-shine' }));
  body.appendChild(svgEl('line', { x1: 32, y1: 14, x2: 32, y2: 24, class: 'knob-pointer' }));
  svg.append(track, arc, body);

  const lab = h('div', 'knob-label', label);
  const val = h('div', 'knob-value', '');
  knob.append(svg, lab, val);
  root.appendChild(knob);

  let norm = clamp01(value);
  let change = onChange;
  let dragging = false;
  let startY = 0;
  let startNorm = 0;

  const render = () => {
    const angle = -135 + 270 * norm;
    body.setAttribute('transform', `rotate(${angle.toFixed(2)} 32 32)`);
    arc.setAttribute('d', norm < 0.004 ? '' : arcPath(32, 32, 27, -135, angle));
    knob.setAttribute('aria-valuenow', Math.round(norm * 100));
    knob.setAttribute('aria-valuetext', format(norm));
    val.textContent = format(norm);
  };

  const set = (n, fire = false) => {
    norm = clamp01(n);
    render();
    if (fire) change(norm);
  };

  knob.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    knob.focus();
    knob.setPointerCapture(e.pointerId);
    dragging = true;
    startY = e.clientY;
    startNorm = norm;
    root.classList.add('dragging');
  });

  knob.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const scale = e.shiftKey ? 5 : 1;
    set(startNorm + (startY - e.clientY) / (180 * scale), true);
  });

  const stop = () => { dragging = false; root.classList.remove('dragging'); };
  knob.addEventListener('pointerup', stop);
  knob.addEventListener('pointercancel', stop);

  knob.addEventListener('wheel', (e) => {
    e.preventDefault();
    set(norm + (e.deltaY < 0 ? 1 : -1) * 0.012, true);
  }, { passive: false });

  knob.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.002 : 0.01;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(norm + step, true); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(norm - step, true); e.preventDefault(); }
    else if (e.key === 'Home') { set(0, true); e.preventDefault(); }
    else if (e.key === 'End') { set(1, true); e.preventDefault(); }
  });

  knob.addEventListener('dblclick', () => set(defaultNorm, true));

  render();

  return {
    el: root,
    setNorm: (n, fire = false) => set(n, fire),
    getNorm: () => norm,
    setOnChange: (fn) => { change = fn; },
  };
}

/**
 * Segmented switch. `options` = [{value,label}], onChange receives the value.
 */
export function makeSwitch(opts) {
  const {
    label, options, value, columns = options.length, onChange = () => {}, param = '',
  } = opts;

  const root = h('div', 'switch-control');
  if (label) root.appendChild(h('div', 'switch-label', label));
  const group = h('div', 'switch');
  group.style.gridTemplateColumns = `repeat(${columns}, 1fr)`;
  if (param) group.dataset.param = param;

  let current = value !== undefined ? value : options[0].value;
  let change = onChange;

  const buttons = options.map((o) => {
    const b = h('button', 'switch-btn', o.label);
    b.type = 'button';
    b.dataset.value = String(o.value);
    b.addEventListener('click', () => {
      set(o.value, true);
      b.blur();
    });
    group.appendChild(b);
    return b;
  });

  const set = (v, fire = false) => {
    current = v;
    for (const b of buttons) b.classList.toggle('on', b.dataset.value === String(v));
    if (fire) change(v);
  };

  set(current);
  root.appendChild(group);

  return {
    el: root,
    set: (v) => set(v, false),
    get: () => current,
    setOnChange: (fn) => { change = fn; },
  };
}

/** LED toggle button (used for SAW / PULSE). */
export function makeToggle(opts) {
  const { label, value = 0, onChange = () => {}, param = '' } = opts;
  const btn = h('button', 'toggle-btn');
  btn.type = 'button';
  if (param) btn.dataset.param = param;
  const led = h('span', 'toggle-led');
  const txt = h('span', 'toggle-label', label);
  btn.append(led, txt);

  let v = value ? 1 : 0;
  let change = onChange;
  const set = (nv, fire = false) => {
    v = nv ? 1 : 0;
    btn.classList.toggle('on', !!v);
    if (fire) change(v);
  };
  btn.addEventListener('click', () => { set(!v, true); btn.blur(); });
  set(v);
  return {
    el: btn,
    set: (nv) => set(nv, false),
    get: () => v,
    setOnChange: (fn) => { change = fn; },
  };
}

/**
 * Bender / modulation lever. Reports -1..1; `spring` returns to centre.
 */
export function makeLever(opts) {
  const { label, spring = true, bipolar = true, onChange = () => {}, param = '' } = opts;
  const root = h('div', 'lever-control');
  const lever = h('div', 'lever');
  lever.tabIndex = 0;
  lever.setAttribute('role', 'slider');
  lever.setAttribute('aria-label', label);
  if (param) lever.dataset.param = param;

  const track = h('div', 'lever-track');
  const center = h('div', 'lever-center');
  const cap = h('div', 'lever-cap');
  track.append(center, cap);
  const lab = h('div', 'lever-label', label);
  lever.append(track, lab);
  root.appendChild(lever);

  let value = 0;
  let change = onChange;
  let dragging = false;
  let startY = 0;
  let startVal = 0;

  const render = () => {
    const pct = bipolar ? (value + 1) / 2 : value;
    cap.style.bottom = `calc(${(pct * 100).toFixed(2)}% - 8px)`;
    lever.setAttribute('aria-valuenow', value.toFixed(2));
  };

  const set = (v, fire = false) => {
    value = bipolar ? Math.max(-1, Math.min(1, v)) : Math.max(0, Math.min(1, v));
    render();
    if (fire) change(value);
  };

  const animateToZero = () => {
    const from = value;
    if (Math.abs(from) < 0.001) { set(0, true); return; }
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / 150);
      const e = 1 - Math.pow(1 - k, 3);
      set(from * (1 - e), true);
      if (k < 1) requestAnimationFrame(tick);
      else set(0, true);
    };
    requestAnimationFrame(tick);
  };

  lever.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lever.focus();
    lever.setPointerCapture(e.pointerId);
    dragging = true;
    startY = e.clientY;
    startVal = value;
    const r = track.getBoundingClientRect();
    set(bipolar ? 1 - (2 * (e.clientY - r.top)) / r.height : 1 - (e.clientY - r.top) / r.height, true);
    root.classList.add('dragging');
  });

  lever.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = track.getBoundingClientRect();
    if (e.shiftKey) set(startVal + (startY - e.clientY) / 120, true);
    else set(bipolar ? 1 - (2 * (e.clientY - r.top)) / r.height : 1 - (e.clientY - r.top) / r.height, true);
  });

  const stop = () => {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('dragging');
    if (spring) animateToZero();
  };
  lever.addEventListener('pointerup', stop);
  lever.addEventListener('pointercancel', stop);

  lever.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') { set(value + 0.05, true); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { set(value - 0.05, true); e.preventDefault(); }
  });

  render();

  return {
    el: root,
    setFromExternal: (v) => { if (!dragging) set(v, false); },
    setValue: (v) => set(v, false),
    get: () => value,
    setOnChange: (fn) => { change = fn; },
  };
}
