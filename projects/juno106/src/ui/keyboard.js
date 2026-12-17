// On-screen 49-key keyboard (C2..C6) with pointer glissando and a computer
// keyboard mapping.

const BLACK = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(note) {
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

export function createKeyboard(container, opts = {}) {
  const { first = 36, last = 84, onNoteOn = () => {}, onNoteOff = () => {} } = opts;
  container.innerHTML = '';
  container.classList.add('keyboard');

  const whites = [];
  const blacks = [];
  let whiteCount = 0;
  for (let n = first; n <= last; n++) if (!BLACK.has(n % 12)) whiteCount++;

  const keys = new Map();
  let wi = 0;
  const width = 100 / whiteCount;

  for (let n = first; n <= last; n++) {
    const black = BLACK.has(n % 12);
    const key = document.createElement('div');
    key.className = black ? 'key black' : 'key white';
    key.dataset.note = String(n);
    key.title = noteName(n);

    if (black) {
      key.style.left = `${wi * width - width * 0.3}%`;
      key.style.width = `${width * 0.6}%`;
      blacks.push(key);
    } else {
      key.style.left = `${wi * width}%`;
      key.style.width = `${width}%`;
      whites.push(key);
      wi++;
    }
    keys.set(n, key);
    container.appendChild(key);
  }

  // Make white keys sit under the black ones.
  for (const k of whites) container.appendChild(k);

  const active = new Set();
  let pointerNote = null;
  let pointerId = null;

  function press(note, velocity = 0.8) {
    if (active.has(note)) return;
    active.add(note);
    keys.get(note)?.classList.add('active');
    onNoteOn(note, velocity);
  }

  function release(note) {
    if (!active.has(note)) return;
    active.delete(note);
    keys.get(note)?.classList.remove('active');
    onNoteOff(note);
  }

  function releaseAll() {
    for (const n of [...active]) release(n);
  }

  container.addEventListener('pointerdown', (e) => {
    const key = e.target.closest('.key');
    if (!key) return;
    e.preventDefault();
    const note = Number(key.dataset.note);
    pointerId = e.pointerId;
    pointerNote = note;
    container.setPointerCapture(e.pointerId);
    press(note, 0.85);
  });

  container.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointerId || pointerNote === null) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const key = el && el.closest ? el.closest('.key') : null;
    if (!key || !container.contains(key)) return;
    const note = Number(key.dataset.note);
    if (note !== pointerNote) {
      release(pointerNote);
      pointerNote = note;
      press(note, 0.85);
    }
  });

  const up = (e) => {
    if (pointerId !== null && e.pointerId !== pointerId) return;
    if (pointerNote !== null) release(pointerNote);
    pointerNote = null;
    pointerId = null;
  };
  container.addEventListener('pointerup', up);
  container.addEventListener('pointercancel', up);

  // Computer keyboard: a w s e d f t g y h u j k ...
  const KEYMAP = {
    a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11,
    k: 12, o: 13, l: 14, p: 15, ';': 16, "'": 17,
  };
  const held = new Map();
  let octave = 0;

  function keyDown(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.key === 'z') { octave = Math.max(-2, octave - 1); return; }
    if (e.key === 'x') { octave = Math.min(2, octave + 1); return; }
    const off = KEYMAP[e.key.toLowerCase()];
    if (off === undefined) return;
    const note = 48 + octave * 12 + off;
    if (held.has(e.key.toLowerCase())) return;
    held.set(e.key.toLowerCase(), note);
    press(note, 0.85);
    e.preventDefault();
  }

  function keyUp(e) {
    const k = e.key.toLowerCase();
    if (!held.has(k)) return;
    release(held.get(k));
    held.delete(k);
  }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', releaseAll);

  return {
    press,
    release,
    releaseAll,
    setActive: (note, on) => {
      if (on) {
        active.add(note);
        keys.get(note)?.classList.add('active');
      } else {
        active.delete(note);
        keys.get(note)?.classList.remove('active');
      }
    },
    get activeNotes() { return new Set(active); },
    keys,
  };
}
