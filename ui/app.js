// Padel Coach screen. Plain JavaScript, no build step. Talks only to the local server in app.py.

/* ------------------------------------------------------------------ helpers */

const SVGNS = 'http://www.w3.org/2000/svg';

function setProps(el, props, svg) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class' && !svg) el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
}
function addKids(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
const h = (tag, props, ...kids) => { const el = document.createElement(tag); setProps(el, props); return addKids(el, kids); };
const s = (tag, props, ...kids) => { const el = document.createElementNS(SVGNS, tag); setProps(el, props, true); return addKids(el, kids); };

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<path d="M7.5 5v14M16.5 5v14" stroke-width="2.6"/>',
  prev: '<path d="M18 5.5v13L8.5 12zM6 5v14"/>',
  next: '<path d="M6 5.5v13l9.5-6.500zM18 5v14"/>',
  stepBack: '<path d="M14 6l-6 6 6 6M18 7v10"/>',
  stepFwd: '<path d="M10 6l6 6-6 6M6 7v10"/>',
  slow: '<path d="M4 12a8 8 0 1 0 2.6-5.900"/><path d="M4 4.500v4h4"/><path d="M12 8v4.200l2.600 1.600"/>',
  back: '<path d="M14.500 5.500L8 12l6.500 6.500"/>',
  body: '<circle cx="12" cy="5" r="2"/><path d="M12 7v7M7 10l5-1 5 1M12 14l-3.500 6M12 14l3.500 6"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  alert: '<path d="M12 4l9 15.500H3z"/><path d="M12 10v4.500M12 17.200v.100"/>',
  undo: '<path d="M8 7L4 11l4 4"/><path d="M4 11h10a5 5 0 0 1 0 10h-2"/>',
  redo: '<path d="M16 7l4 4-4 4"/><path d="M20 11H10a5 5 0 0 0 0 10h2"/>',
  zoomIn: '<circle cx="11" cy="11" r="6.500"/><path d="M20 20l-4.300-4.300M11 8.500v5M8.500 11h5"/>',
  zoomOut: '<circle cx="11" cy="11" r="6.500"/><path d="M20 20l-4.300-4.300M8.500 11h5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.600-5.900"/><path d="M20 4.500v4h-4"/>',
  film: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M10 9.500v5l4.500-2.500z"/>',
  chart: '<path d="M4 19h16M6.500 15l3.500-4 3 2.500 4.500-6.500"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  sort: '<path d="M8 10l4-4 4 4M8 14l4 4 4-4"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
function icon(name, size = 18, stroke = 1.9) {
  const el = s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' });
  el.innerHTML = ICONS[name] || '';
  return el;
}

async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  let j = null;
  try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) throw new Error((j && j.error) || `the app answered ${r.status}`);
  return j;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const enc = encodeURIComponent;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function fmtTime(sec) {
  if (!isNum(sec)) return '–:––';
  sec = Math.max(0, sec);
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = Math.floor(sec % 60);
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
}
function fmtLength(sec) {
  if (!isNum(sec)) return '';
  if (sec < 90) return `${Math.round(sec)} sec`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
function fmtEta(sec) {
  if (!isNum(sec)) return 'Working out how long it will take…';
  if (sec < 50) return 'Less than a minute left';
  return `About ${fmtLength(sec)} left`;
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  if (Number.isNaN(+d)) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
const fmtSize = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`);
const fmtNum = (v, d = 0) => (isNum(v) ? v.toFixed(d).replace(/\.0+$/, '') : '–');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

function toast(msg, kind = 'info') {
  const box = document.getElementById('toasts');
  const el = h('div', { class: `toast ${kind}` }, kind === 'error' ? icon('alert', 18) : icon('check', 18), h('span', { text: msg }));
  box.append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, kind === 'error' ? 7000 : 3500);
}

const store = {
  get(k, d) { try { const v = localStorage.getItem('padel.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('padel.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

function segmented(label, options, value, onChange, cls = '') {
  const wrap = h('div', { class: `seg ${cls}`, role: 'group', 'aria-label': label });
  const btns = options.map(([val, text]) => {
    const b = h('button', { type: 'button', class: 'seg-b', 'aria-pressed': String(val === value), text, onclick: () => { set(val); onChange(val); } });
    b.dataset.val = String(val);
    return b;
  });
  function set(val) { btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.val === String(val)))); }
  wrap.append(...btns);
  wrap.set = set;
  return wrap;
}

function stateBox({ ico, title, text, actions, spinner, cls = '' }) {
  return h('div', { class: `state ${cls}` },
    spinner ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : ico ? h('span', { class: 'state-ico' }, icon(ico, 26, 1.6)) : null,
    title ? h('h2', { text: title }) : null,
    text ? (text instanceof Node ? text : h('p', { text })) : null,
    actions ? h('div', { class: 'state-actions' }, actions) : null);
}

/* ------------------------------------------------------- coaching vocabulary */

const FLAGS = {
  no_hop: { short: 'No hop', label: 'No hop before the ball', tip: 'No small hop was seen just before this shot (coaches call it the split-step).' },
  late_turn: { short: 'Turned late', label: 'Turned late', tip: 'Your shoulders were still facing the net less than 0.35 s before you hit.' },
  straight_legs: { short: 'Straight legs', label: 'Legs too straight', tip: 'Your knees were bent less than 15° when you hit.' },
  behind_body: { short: 'Hit behind', label: 'Hit behind the body', tip: 'The ball was met next to or behind your body, not in front.' },
  racket_down: { short: 'Racket low', label: 'Racket hanging low', tip: 'Before this shot your racket hand was down by your hips, not up in front of your chest.' },
};

// Rough targets for a recreational beginner. good >= lo, "nearly" >= near, otherwise needs work.
const METRICS = {
  knee_bend_deg: {
    label: 'Knee bend when hitting', short: 'Knee bend', unit: '°', digits: 0, min: 0, max: 60, lo: 25, hi: 45, near: 15, target: '25–45°',
    explain: 'How much your knees are bent at the moment you hit. Padel balls stay low, so aim for 25–45°. Under 15° is standing straight.',
  },
  turned_early_s: {
    label: 'Turned sideways early', short: 'Turned early', unit: ' s', digits: 2, min: 0, max: 1.2, lo: 0.5, hi: 1.2, near: 0.35, target: '0.5 s or more',
    explain: 'How long before the hit your shoulders were already turned sideways. Aim for half a second or more, so you are not rushed.',
  },
  ready_hand_height: {
    label: 'Racket up while waiting', short: 'Ready position', unit: '', digits: 2, min: -0.2, max: 1, lo: 0.5, hi: 1, near: 0.3, target: '0.5 or more',
    explain: 'Where your racket hand was just before the shot. 0 is hip height, about 1 is chest height. Aim for 0.5 or more: racket up in front of you.',
  },
  ready_knee_bend_deg: {
    label: 'Knees soft while waiting', short: 'Knees while waiting', unit: '°', digits: 0, min: 0, max: 45, lo: 15, hi: 30, near: 10, target: '15–30°',
    explain: 'Knee bend while you wait for the ball. A little bend (15–30°) lets you start moving sooner.',
  },
  shoulder_turn_deg: {
    label: 'Shoulder turn', short: 'Shoulder turn', unit: '°', digits: 0, min: 0, max: 90, lo: 40, hi: 90, near: 25, target: '40° or more',
    explain: 'How far your shoulders turned away from the net during the shot. Around 40° or more on normal shots from the back.',
  },
  split_step_pct: {
    label: 'Small hop before the ball', short: 'Small hop', unit: '%', digits: 0, min: 0, max: 100, lo: 70, hi: 100, near: 50, target: '70% of shots or more',
    explain: 'A tiny hop as the other player hits, so you land ready to move either way (coaches call it the split-step). Aim for 7 shots out of 10.',
  },
  middle_pct: {
    label: 'Time in the middle of the court', short: 'Time in the middle', unit: '%', digits: 0, min: 0, max: 100, lo: 0, hi: 30, near: 40, lowerIsBetter: true, target: 'under 30%',
    explain: 'The middle is where balls land at your feet. Aim to spend under 30% of the time there: be at the net or at the back.',
  },
};
function rate(key, v) {
  const m = METRICS[key];
  if (!isNum(v) || !m) return 'na';
  if (m.lowerIsBetter) return v <= m.hi ? 'good' : v <= m.near ? 'near' : 'bad';
  return v >= m.lo ? 'good' : v >= m.near ? 'near' : 'bad';
}
const RATE_WORD = { good: 'Good', near: 'Nearly there', bad: 'Needs work', na: 'Not measured' };
const fmtMetric = (key, v) => (isNum(v) ? `${fmtNum(v, METRICS[key].digits)}${METRICS[key].unit}` : '–');

function gauge(key, value, extraLabel) {
  const m = METRICS[key];
  const pos = (v) => clamp(((v - m.min) / (m.max - m.min)) * 100, 0, 100);
  const st = rate(key, value);
  return h('div', { class: `gauge ${st}`, role: 'img', 'aria-label': `${m.short}: ${fmtMetric(key, value)}. Target ${m.target}.${extraLabel ? ' ' + extraLabel : ''}` },
    h('div', { class: 'gauge-band', style: `left:${pos(m.lo)}%;width:${pos(m.hi) - pos(m.lo)}%` }),
    isNum(value) ? h('div', { class: 'gauge-dot', style: `left:${pos(value)}%` }) : null);
}
function rateChip(st, word) {
  return h('span', { class: `rate ${st}` }, st === 'good' ? icon('check', 13, 2.6) : st === 'bad' ? icon('alert', 13, 2.2) : null, word || RATE_WORD[st]);
}

/* -------------------------------------------------------------------- router */

const app = document.getElementById('app');
let dispose = null;

function route() {
  if (dispose) { try { dispose(); } catch (e) { console.error(e); } dispose = null; }
  app.replaceChildren();
  const hash = location.hash.replace(/^#/, '') || '/';
  let nav = 'library';
  if (hash.startsWith('/v/')) dispose = sessionView(app, decodeURIComponent(hash.slice(3)));
  else if (hash === '/progress') { nav = 'progress'; dispose = progressView(app); }
  else dispose = libraryView(app);
  document.querySelectorAll('.top-nav a').forEach((a) => {
    if (a.dataset.nav === nav && !hash.startsWith('/v/')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.body.classList.toggle('in-session', hash.startsWith('/v/'));
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

/* ------------------------------------------------------------------- library */

function libraryView(root) {
  let alive = true, timer = null, videos = null, failed = 0;
  const cards = new Map();
  const views = store.get('views', {});
  const lengths = {}; // name -> seconds, read from the thumbnail

  const countEl = h('p', { class: 'page-sub' });
  const analyseAllBtn = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: analyseAll });
  const refreshBtn = h('button', { type: 'button', class: 'btn', onclick: () => load(true) }, icon('refresh', 16), 'Check for new videos');
  const grid = h('div', { class: 'cards' });
  const notice = h('div', { class: 'notice', hidden: true });
  const body = h('div', { class: 'lib-body' }, stateBox({ spinner: true, text: 'Looking for your videos…' }));
  const page = h('main', { class: 'page' },
    h('div', { class: 'page-head' },
      h('div', {}, h('h1', { text: 'Your videos' }), countEl),
      h('div', { class: 'page-actions' }, analyseAllBtn, refreshBtn)),
    notice, body);
  root.append(page);

  function howTo(open) {
    return h('details', { class: 'howto', open },
      h('summary', {}, 'How to add a video from your iPhone'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Plug the iPhone into the Mac with the cable and unlock it.'),
        h('li', {}, 'Open ', h('strong', { text: 'Image Capture' }), ' on the Mac (press ⌘ + Space, type “Image Capture”, press Return).'),
        h('li', {}, 'Click your iPhone in the list on the left, then pick the padel videos.'),
        h('li', {}, 'In ', h('strong', { text: 'Import To' }), ' at the bottom choose ', h('strong', { text: 'Other…' }), ' and select the ', h('code', { text: 'videos' }), ' folder inside the padel-coach folder.'),
        h('li', {}, 'Click ', h('strong', { text: 'Download' }), '. When it finishes, come back here and click ', h('strong', { text: 'Check for new videos' }), '.')),
      h('p', { class: 'hint', text: 'Filming tip: phone high on the back glass, in the middle, pointing at the net, with your whole half of the court in the picture.' }));
  }

  async function load(manual) {
    clearTimeout(timer);
    if (manual) refreshBtn.classList.add('busy');
    try {
      const d = await api('/api/videos');
      if (!alive) return;
      videos = d.videos || [];
      failed = 0;
      notice.hidden = true;
      render();
      if (manual) toast(videos.length ? `${plural(videos.length, 'video')} in the folder` : 'No videos in the folder yet');
    } catch (e) {
      if (!alive) return;
      failed++;
      if (!videos) {
        body.replaceChildren(stateBox({ ico: 'alert', cls: 'error', title: 'Padel Coach isn’t answering', text: 'The small program behind this page seems to be closed. Start the app again (./start.sh), then try again.', actions: h('button', { type: 'button', class: 'btn primary', onclick: () => load(true) }, 'Try again') }));
      } else {
        notice.hidden = false;
        notice.replaceChildren(icon('alert', 18), h('span', { text: 'Lost contact with Padel Coach. If you closed its window, open it again. Retrying…' }));
      }
    }
    refreshBtn.classList.remove('busy');
    schedule();
  }
  function schedule() {
    clearTimeout(timer);
    if (!alive) return;
    const active = videos && videos.some((v) => v.status === 'queued' || v.status === 'analysing');
    timer = setTimeout(load, active ? 2000 : failed ? 4000 : 20000);
  }
  const onFocus = () => { if (alive) load(); };
  window.addEventListener('focus', onFocus);

  function render() {
    const news = videos.filter((v) => v.status === 'new');
    const busy = videos.filter((v) => v.status === 'queued' || v.status === 'analysing').length;
    const done = videos.filter((v) => v.status === 'done').length;
    countEl.textContent = videos.length
      ? [plural(videos.length, 'video'), done ? `${done} analysed` : null, busy ? `${busy} being analysed` : null, news.length ? `${news.length} new` : null].filter(Boolean).join(' · ')
      : 'Film a match or a lesson, copy it here, and get one clear thing to work on.';
    analyseAllBtn.hidden = news.length < 2;
    analyseAllBtn.textContent = `Analyse all ${news.length} new videos`;

    if (!videos.length) {
      cards.clear();
      body.replaceChildren(h('div', { class: 'empty' },
        h('div', { class: 'empty-art', 'aria-hidden': 'true' }, icon('film', 34, 1.4)),
        h('h2', { text: 'No videos yet' }),
        h('p', { text: 'Copy your padel videos from the iPhone into the videos folder and they will show up here.' }),
        howTo(true)));
      return;
    }
    if (!grid.isConnected) body.replaceChildren(grid, howTo(false));
    const order = { analysing: 0, queued: 1, error: 2, new: 3, done: 4 };
    const sorted = [...videos].sort((a, b) => (order[a.status] - order[b.status]) || b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    const seen = new Set();
    sorted.forEach((v, i) => {
      seen.add(v.name);
      let c = cards.get(v.name);
      if (!c) { c = makeCard(v); cards.set(v.name, c); }
      c.update(v);
      if (grid.children[i] !== c.el) grid.insertBefore(c.el, grid.children[i] || null);
    });
    for (const [name, c] of cards) if (!seen.has(name)) { c.el.remove(); cards.delete(name); }
  }

  function makeCard(v0) {
    const name = v0.name;
    // Poster and length come from the server (a small JPEG), so no 1.8 GB file is opened per card.
    const thumbVid = h('img', { class: 'thumb-v', alt: '', loading: 'lazy', src: v0.thumb || `/api/thumb/${enc(name)}` });
    const lenEl = h('span', { class: 'thumb-len' });
    const thumb = h('div', { class: 'thumb' }, h('span', { class: 'thumb-ph' }, icon('film', 28, 1.4)), thumbVid, lenEl);
    if (isNum(v0.duration_s)) { lengths[name] = v0.duration_s; lenEl.textContent = fmtLength(v0.duration_s); }
    thumbVid.addEventListener('load', () => thumb.classList.add('ready'));
    thumbVid.addEventListener('error', () => thumbVid.remove());
    const title = h('h3', { class: 'card-title', text: name.replace(/\.[^.]+$/, ''), title: name });
    const meta = h('p', { class: 'card-meta' });
    const bodyEl = h('div', { class: 'card-body' });
    const badge = h('span', { class: 'badge' });
    const el = h('article', { class: 'card' }, thumb, h('div', { class: 'card-main' }, h('div', { class: 'card-top' }, title, badge), meta, bodyEl));
    const card = { el, v: v0, sig: '', update };
    let bar, pct, eta;

    function update(v) {
      card.v = v;
      const sig = [v.status, v.error, JSON.stringify(v.summary)].join('|');
      if (sig !== card.sig) { card.sig = sig; paint(v); }
      if (v.status === 'analysing' && bar) {
        const p = clamp(v.progress || 0, 0, 1);
        bar.style.width = `${(p * 100).toFixed(1)}%`;
        bar.parentElement.setAttribute('aria-valuenow', String(Math.round(p * 100)));
        pct.textContent = `${Math.round(p * 100)}%`;
        eta.textContent = fmtEta(v.eta_s);
      }
    }
    function paint(v, keepFocus) {
      const hadFocus = keepFocus && bodyEl.contains(document.activeElement);
      el.dataset.status = v.status;
      meta.textContent = [fmtDate(v.date), fmtSize(v.size_mb)].join(' · ');
      const B = { new: 'New', queued: 'Waiting', analysing: 'Analysing', done: 'Analysed', error: 'Didn’t work' };
      badge.textContent = B[v.status] || v.status;
      badge.className = `badge ${v.status}`;
      bar = pct = eta = null;
      const kids = [];
      if (v.status === 'new') {
        const cur = views[name] || 'behind';
        const len = lengths[name];
        kids.push(
          h('p', { class: 'field-label', id: `w-${cards.size}`, text: 'Where was the phone?' }),
          segmented('Where was the phone?', [['behind', 'Behind me'], ['side', 'At the side']], cur, (val) => { views[name] = val; store.set('views', views); }, 'wide'),
          h('button', { type: 'button', class: 'btn primary block', onclick: (e) => analyse(name, e.currentTarget) }, 'Analyse this video'),
          h('p', { class: 'hint', text: len ? `Takes about as long as the video: around ${fmtLength(len)}. You can leave it running.` : 'Takes about as long as the video itself. You can leave it running.' }));
      } else if (v.status === 'queued') {
        kids.push(
          h('p', { class: 'card-line', text: 'Waiting for its turn. Videos are analysed one at a time.' }),
          h('button', { type: 'button', class: 'btn block', onclick: () => cancel(name) }, 'Take out of the line'));
      } else if (v.status === 'analysing') {
        bar = h('div', { class: 'bar-fill' });
        pct = h('strong', { class: 'bar-pct', text: '0%' });
        eta = h('span', { class: 'bar-eta', text: fmtEta(null) });
        kids.push(
          h('div', { class: 'bar-row' }, pct, eta),
          h('div', { class: 'bar', role: 'progressbar', 'aria-label': `Analysing ${name}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, bar),
          h('p', { class: 'hint', text: 'Analysis runs at about the speed of the video, so a 50-minute match takes about 50 minutes. It’s fine to leave it running: keep the app running and the Mac awake.' }),
          h('button', { type: 'button', class: 'btn block', onclick: () => cancel(name) }, 'Stop'));
      } else if (v.status === 'error') {
        kids.push(
          h('p', { class: 'card-line bad' }, icon('alert', 16), h('span', { text: 'The analysis stopped before it finished.' })),
          v.error ? h('p', { class: 'hint mono', text: v.error }) : null,
          h('p', { class: 'hint', text: 'Try once more. If it fails again, the file may be damaged: copy it from the iPhone again.' }),
          h('button', { type: 'button', class: 'btn primary block', onclick: (e) => analyse(name, e.currentTarget) }, 'Try again'));
      } else {
        const sm = v.summary || {};
        kids.push(
          h('p', { class: 'card-stats' }, h('strong', { text: plural(sm.shots || 0, 'shot') }), isNum(sm.shots_measured) && sm.shots_measured < (sm.shots || 0) ? `, ${sm.shots_measured} measured` : '', sm.duration_s ? ` in ${fmtLength(sm.duration_s)}` : ''),
          sm.top_fix ? h('div', { class: 'card-fix' }, h('span', { class: 'eyebrow', text: 'Work on' }), h('span', { class: 'card-fix-t', text: sm.top_fix })) : h('p', { class: 'hint', text: sm.shots ? 'Nothing clearly off was found.' : 'No shots were found. Open it for tips on filming the next one.' }),
          h('a', { class: 'btn primary block', href: `#/v/${enc(name)}` }, 'Open', icon('arrowRight', 16)));
      }
      bodyEl.replaceChildren(...kids.filter(Boolean));
      if (hadFocus) bodyEl.querySelector('.btn.primary')?.focus();
    }
    return card;
  }

  async function analyse(name, btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Starting…'; }
    try {
      await api('/api/analyse', { name, view: views[name] || 'behind', model: 'full' });
    } catch (e) {
      toast(`Couldn’t start the analysis of ${name} (${e.message}). Check that Padel Coach is still open.`, 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Analyse this video'; }
      return false;
    }
    await load();
    return true;
  }
  async function analyseAll() {
    analyseAllBtn.disabled = true;
    const news = videos.filter((v) => v.status === 'new');
    let ok = 0;
    for (const v of news) {
      try { await api('/api/analyse', { name: v.name, view: views[v.name] || 'behind', model: 'full' }); ok++; } catch { /* reported below */ }
    }
    analyseAllBtn.disabled = false;
    if (ok < news.length) toast(`${news.length - ok} of ${news.length} videos couldn’t be queued. Check that Padel Coach is still open.`, 'error');
    else toast(`${ok} videos lined up. They are analysed one after another.`);
    load();
  }
  async function cancel(name) {
    try { await api('/api/cancel', { name }); } catch (e) { toast(`Couldn’t stop it (${e.message}).`, 'error'); }
    load();
  }

  load();
  return () => { alive = false; clearTimeout(timer); window.removeEventListener('focus', onFocus); cards.forEach((c) => c.el.querySelector('video')?.removeAttribute('src')); };
}

/* ------------------------------------------------------------------- session */

const BONES = [[1, 2], [1, 7], [2, 8], [7, 8], [1, 3], [3, 5], [2, 4], [4, 6], [7, 9], [9, 11], [8, 10], [10, 12]];
const CORNERS = [
  { name: 'Back left', where: 'where the back glass meets the left wall, on the floor', at: [0, 10] },
  { name: 'Back right', where: 'where the back glass meets the right wall, on the floor', at: [10, 10] },
  { name: 'Net right', where: 'where the net meets the right wall, on the floor', at: [10, 0] },
  { name: 'Net left', where: 'where the net meets the left wall, on the floor', at: [0, 0] },
];
const SIDE_NOTE = 'Forehand or backhand is worked out from where your hitting hand is in the picture, assuming your back is to the camera. It can be wrong when you turn to face the camera.';
const ZONE_WORD = { back: 'At the back', middle: 'In the middle', net: 'At the net' };

function sessionView(root, name) {
  let alive = true;
  const cleanups = [];
  const main = h('main', { class: 'session' }, stateBox({ spinner: true, text: 'Opening your video…' }));
  root.append(main);

  (async () => {
    let R;
    try {
      R = await api(`/api/result/${enc(name)}`);
    } catch (e) {
      if (!alive) return;
      main.replaceChildren(stateBox({ ico: 'alert', cls: 'error', title: 'This video hasn’t been analysed yet', text: `There are no results for “${name}”. Go back to your videos and click Analyse.`, actions: h('a', { class: 'btn primary', href: '#/' }, 'Back to your videos') }));
      return;
    }
    if (!alive) return;
    build(R);
  })();

  function build(R0) {
    let R = R0;
    let shots = [];
    let dur = 0;
    let poses = null, posesState = 'loading';
    let cur = -1;
    let userRate = 1;
    let showSkel = store.get('skeleton', true);
    let queue = null; // slow-motion playlist
    let dirty = true, lastT = -1, raf = 0, mediaT = null;
    let zoom = 1;
    let tab = store.get('tab', 'coach');
    let calib = null; // { hist:[[pts]], hi, drag, saving, error }
    let statsSide = 'all';
    let sort = { key: 'n', dir: 1 };
    let followDot = store.get('followDot', true);
    let scrubbing = false;
    let courtRefs = null, shotRefs = null, tableRows = null;

    const startOf = (sh) => Math.max(0, sh.t - 1.5);
    const measured = () => shots.filter((x) => !x.far);
    const nMeasured = () => (isNum(R.shots_measured) ? R.shots_measured : measured().length);
    let tpage = 0;
    const byN = (n) => shots.find((x) => x.n === n);
    function setResult(r) {
      R = r;
      shots = [...(R.shots || [])].sort((a, b) => a.t - b.t);
      dur = Math.max(R.duration_s || 0, isNum(video?.duration) ? video.duration : 0, shots.length ? shots[shots.length - 1].t + 1 : 0, 1);
    }

    /* ---------- video stage ---------- */
    const video = h('video', { class: 'vid', playsinline: true, preload: 'auto', src: `/media/${enc(name)}`, 'aria-label': `Video ${name}` });
    setResult(R);
    const canvas = h('canvas', { class: 'overlay', 'aria-hidden': 'true' });
    const ctx = canvas.getContext('2d');
    const stageMsg = h('div', { class: 'stage-msg' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { text: 'Loading the video…' }));
    const banner = h('div', { class: 'stage-banner', hidden: true });
    const calibHint = h('div', { class: 'stage-hint', hidden: true });
    const skelNote = h('div', { class: 'stage-note', hidden: true });
    const stage = h('div', { class: 'stage' }, video, canvas, skelNote, banner, calibHint, stageMsg);

    let bufT = 0;
    const showBuffer = (on, text) => {
      clearTimeout(bufT);
      if (stage.classList.contains('failed')) return;
      if (!on) { stageMsg.hidden = true; return; }
      bufT = setTimeout(() => { stageMsg.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { text: text || 'Loading…' })); stageMsg.hidden = false; }, 300);
    };
    function videoFailed() {
      stage.classList.add('failed');
      clearTimeout(bufT);
      const link = location.origin + '/' + location.hash;
      stageMsg.hidden = false;
      stageMsg.replaceChildren(h('div', { class: 'stage-error' },
        icon('alert', 28, 1.6),
        h('h2', { text: 'This video can’t play in this browser' }),
        h('p', { text: 'iPhone videos play best in Safari. Open Safari and paste this address:' }),
        h('code', { text: link }),
        h('button', { type: 'button', class: 'btn', onclick: async (e) => { try { await navigator.clipboard.writeText(link); e.currentTarget.textContent = 'Copied'; } catch { toast('Select the address and copy it with ⌘C.', 'error'); } } }, 'Copy the address'),
        h('p', { class: 'hint', text: 'The coach’s advice, the numbers and the court map on the right still work.' })));
    }
    video.addEventListener('error', videoFailed);
    video.addEventListener('loadedmetadata', () => {
      if (!video.videoWidth) return videoFailed();
      setResult(R); main.classList.toggle('portrait', video.videoHeight > video.videoWidth); sizeCanvas(); buildTicks(); updateTime();
    });
    video.addEventListener('loadeddata', () => { showBuffer(false); dirty = true; });
    video.addEventListener('waiting', () => showBuffer(true, 'Loading…'));
    video.addEventListener('seeking', () => { if (video.readyState < 2) showBuffer(true, 'Loading…'); });
    for (const ev of ['canplay', 'playing', 'seeked']) video.addEventListener(ev, () => { showBuffer(false); dirty = true; });
    for (const ev of ['play', 'pause', 'ended']) video.addEventListener(ev, () => syncPlayBtn());
    video.addEventListener('ended', () => { if (queue) nextInQueue(); });
    video.addEventListener('click', () => { if (!calib) togglePlay(); });
    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      const onFrame = (_now, meta) => { mediaT = meta.mediaTime; dirty = true; if (alive) video.requestVideoFrameCallback(onFrame); };
      video.requestVideoFrameCallback(onFrame);
    }

    function contentRect() {
      const cw = stage.clientWidth, ch = stage.clientHeight;
      const vw = video.videoWidth || R.video_w || 16, vh = video.videoHeight || R.video_h || 9;
      const k = Math.min(cw / vw, ch / vh);
      const w = vw * k, hh = vh * k;
      return { x: (cw - w) / 2, y: (ch - hh) / 2, w, h: hh };
    }
    function sizeCanvas() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(stage.clientWidth * dpr), hh = Math.round(stage.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
      dirty = true;
    }
    const ro = new ResizeObserver(() => { sizeCanvas(); buildTicks(); });
    ro.observe(stage);
    cleanups.push(() => ro.disconnect());

    /* ---------- skeleton ---------- */
    fetch(`/api/poses/${enc(name)}`).then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }).then((buf) => {
      const J = (R.joints || []).length || 13;
      const per = 4 + J * 4;
      let n = R.frames;
      if (!n || n * per !== buf.byteLength) n = Math.floor(buf.byteLength / per);
      if (!n) throw new Error('empty');
      poses = { n, J, times: new Float32Array(buf, 0, n), pts: new Uint16Array(buf, n * 4, n * J * 2) };
      posesState = 'ok';
      dirty = true;
    }).catch(() => {
      posesState = 'missing';
      if (!alive) return;
      skelNote.hidden = false;
      skelNote.textContent = 'The body lines for this video are missing. Analyse it again to get them back.';
      skelBtn.disabled = true;
    });

    function poseIndex(t) { // last sample with time <= t
      const T = poses.times;
      let lo = 0, hi = poses.n - 1;
      if (t <= T[0]) return 0;
      if (t >= T[hi]) return hi;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
      return lo;
    }
    function poseAt(t) {
      if (!poses) return null;
      const T = poses.times, J = poses.J, P = poses.pts;
      const i = poseIndex(t), j = Math.min(i + 1, poses.n - 1);
      const gap = T[j] - T[i];
      if (t < T[0] - 0.2 || t > T[poses.n - 1] + 0.2) return null;
      let f = gap > 0 ? clamp((t - T[i]) / gap, 0, 1) : 0;
      if (gap > 0.25) f = f < 0.5 ? 0 : 1; // a hole in the data: snap, don't glide across it
      if (gap > 0.25 && Math.min(Math.abs(t - T[i]), Math.abs(t - T[j])) > 0.15) return null;
      const out = new Array(J);
      for (let k = 0; k < J; k++) {
        const ax = P[(i * J + k) * 2], ay = P[(i * J + k) * 2 + 1], bx = P[(j * J + k) * 2], by = P[(j * J + k) * 2 + 1];
        const aOk = ax !== 65535 && ay !== 65535, bOk = bx !== 65535 && by !== 65535;
        if (aOk && bOk) out[k] = [(ax + (bx - ax) * f) / 65534, (ay + (by - ay) * f) / 65534];
        else if (aOk && f < 0.5) out[k] = [ax / 65534, ay / 65534];
        else if (bOk && f >= 0.5) out[k] = [bx / 65534, by / 65534];
        else out[k] = null;
      }
      return out;
    }

    function drawOverlay(t) {
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, stage.clientWidth, stage.clientHeight);
      const c = contentRect();
      if (calib) return drawCalib(c);
      if (!showSkel || !poses || stage.classList.contains('failed')) return;
      const pose = poseAt(t);
      if (!pose) return;
      const X = (p) => c.x + p[0] * c.w, Y = (p) => c.y + p[1] * c.h;
      const lw = clamp(c.h / 230, 2, 5);
      const right = (R.settings?.hand || 'right') !== 'left';
      const arm = right ? new Set(['2-4', '4-6']) : new Set(['1-3', '3-5']);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const seg = (a, b, col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke(); };
      const lines = [];
      for (const [a, b] of BONES) if (pose[a] && pose[b]) lines.push([pose[a], pose[b], arm.has(`${a}-${b}`)]);
      if (pose[0] && pose[1] && pose[2]) lines.push([pose[0], [(pose[1][0] + pose[2][0]) / 2, (pose[1][1] + pose[2][1]) / 2], false]);
      for (const [a, b] of lines) seg(a, b, 'rgba(8,12,18,.55)', lw + 3);
      for (const [a, b, hit] of lines) seg(a, b, hit ? '#d9f03f' : 'rgba(255,255,255,.95)', lw);
      const hitJ = right ? [4, 6] : [3, 5];
      pose.forEach((p, k) => {
        if (!p) return;
        const r = k === 0 ? lw * 2.2 : lw * 1.15;
        ctx.beginPath(); ctx.arc(X(p), Y(p), r + 1.5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,12,18,.6)'; ctx.fill();
        ctx.beginPath(); ctx.arc(X(p), Y(p), r, 0, Math.PI * 2);
        if (k === 0) { ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = lw * 0.8; ctx.stroke(); } else { ctx.fillStyle = hitJ.includes(k) ? '#d9f03f' : '#fff'; ctx.fill(); }
      });
    }

    /* ---------- playback ---------- */
    function seek(t) { video.currentTime = clamp(t, 0, Math.max(0, (isNum(video.duration) ? video.duration : dur) - 0.01)); mediaT = null; dirty = true; }
    function userSeek(t) { endQueue(false); seek(t); }
    function play() { const p = video.play(); if (p && p.catch) p.catch(() => {}); }
    function togglePlay() {
      if (queue) { endQueue(true); return; }
      if (video.paused) { if (video.ended) seek(0); play(); } else video.pause();
    }
    function setRate(r) { userRate = r; video.playbackRate = r; rateSeg.set(r); }
    function step(dir) { endQueue(false); video.pause(); seek(video.currentTime + dir / 30); }
    function currentIndex(t) {
      let lo = 0, hi = shots.length - 1, ans = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (startOf(shots[mid]) <= t + 0.02) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
      return ans;
    }
    function goShot(sh, andPlay = true) { if (!sh) return; userSeek(startOf(sh)); if (andPlay) play(); }
    function prevShot() {
      if (!shots.length) return;
      const t = video.currentTime, i = currentIndex(t);
      if (i < 0) return goShot(shots[0], !video.paused);
      goShot(t - startOf(shots[i]) > 2.2 ? shots[i] : shots[Math.max(0, i - 1)], !video.paused);
    }
    function nextShot() {
      if (!shots.length) return;
      const i = currentIndex(video.currentTime);
      if (i < shots.length - 1) goShot(shots[i + 1], !video.paused);
    }
    function playQueue(list, label) {
      list = list.filter(Boolean);
      if (!list.length) return;
      queue = { list, i: 0, label, armed: false };
      startQueueItem();
    }
    function startQueueItem() {
      const sh = queue.list[queue.i];
      queue.to = Math.min(dur, sh.t + 1);
      queue.armed = false;
      video.playbackRate = 0.5;
      seek(startOf(sh));
      play();
      banner.hidden = false;
      banner.replaceChildren(
        h('span', { class: 'banner-dot', 'aria-hidden': 'true' }),
        h('span', { text: `${queue.label} · ${queue.list.length > 1 ? `${queue.i + 1} of ${queue.list.length} · ` : ''}shot ${sh.n} · half speed` }),
        h('button', { type: 'button', class: 'banner-x', 'aria-label': 'Stop the replay', onclick: () => endQueue(true) }, icon('x', 16, 2.2)));
    }
    function nextInQueue() { if (!queue) return; queue.i++; if (queue.i < queue.list.length) startQueueItem(); else endQueue(true); }
    function endQueue(pause) {
      if (!queue) return;
      queue = null;
      banner.hidden = true;
      video.playbackRate = userRate;
      if (pause) video.pause();
    }
    const slowReplay = () => { const i = currentIndex(video.currentTime); const sh = shots[Math.max(0, i)]; if (sh) playQueue([sh], 'Slow motion'); };

    /* ---------- transport ---------- */
    const iconBtn = (ic, label, fn, cls = '') => h('button', { type: 'button', class: `ib ${cls}`, 'aria-label': label, title: label, onclick: fn }, icon(ic, 20));
    const playBtn = h('button', { type: 'button', class: 'ib play', 'aria-label': 'Play', title: 'Play or pause (Space)', onclick: togglePlay }, icon('play', 22));
    function syncPlayBtn() {
      const playing = !video.paused && !video.ended;
      playBtn.replaceChildren(icon(playing ? 'pause' : 'play', 22));
      playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    const timeEl = h('span', { class: 'time', 'aria-label': 'Time in the video' });
    const rateSeg = segmented('Playback speed', [[0.25, '¼×'], [0.5, '½×'], [1, '1×']], 1, (r) => { endQueue(false); setRate(r); });
    const skelBtn = h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(showSkel), title: 'Show or hide the lines drawn on your body', onclick: () => { showSkel = !showSkel; store.set('skeleton', showSkel); skelBtn.setAttribute('aria-pressed', String(showSkel)); dirty = true; } }, icon('body', 18), h('span', { text: 'Body lines' }));
    const slowBtn = h('button', { type: 'button', class: 'btn small', title: 'Replay this shot in slow motion (S)', onclick: slowReplay }, icon('slow', 16), h('span', { text: 'Slow replay' }));
    const transport = h('div', { class: 'transport' },
      h('div', { class: 'tr-group' },
        iconBtn('prev', 'Previous shot (left arrow)', prevShot),
        iconBtn('stepBack', 'One frame back (comma)', () => step(-1)),
        playBtn,
        iconBtn('stepFwd', 'One frame forward (full stop)', () => step(1)),
        iconBtn('next', 'Next shot (right arrow)', nextShot)),
      slowBtn, timeEl,
      h('div', { class: 'tr-group end' }, rateSeg));
    function updateTime() { timeEl.textContent = `${fmtTime(video.currentTime)} / ${fmtTime(dur)}`; }

    /* ---------- timeline (one canvas: stays fast with 600 shots in a 30-minute video) ---------- */
    const TLH = 86, PAD = 12, LANE = { forehand: 36, backhand: 60 };
    const tlCanvas = h('canvas', { class: 'tl-canvas', role: 'img', 'aria-label': 'Timeline of the video with every shot marked. Use the left and right arrow keys to move between shots, or the All shots tab for a list.' });
    const tctx = tlCanvas.getContext('2d');
    const track = h('div', { class: 'tl-track' }, tlCanvas);
    const scroller = h('div', { class: 'tl-scroll', tabindex: '0', role: 'group', 'aria-label': 'Timeline. Left and right arrow keys move between shots.' }, track);
    const zoomLabel = h('span', { class: 'tl-zoom-l' });
    const zoomOutB = h('button', { type: 'button', class: 'ib small', 'aria-label': 'Zoom out the timeline', title: 'Zoom out', onclick: () => setZoom(zoom / 1.6) }, icon('zoomOut', 16));
    const zoomInB = h('button', { type: 'button', class: 'ib small', 'aria-label': 'Zoom in the timeline', title: 'Zoom in', onclick: () => setZoom(zoom * 1.6) }, icon('zoomIn', 16));
    const fitB = h('button', { type: 'button', class: 'btn tiny', onclick: () => setZoom(1), text: 'Whole video' });
    const farLegend = h('span', { class: 'lg' }, h('i', { class: 'mk far' }), 'Too far to measure');
    const sideLegend = h('span', { class: 'lg side-lg' }, h('i', { class: 'sd near' }), 'Your side', h('i', { class: 'sd far' }), 'Far side of the net');
    const tl = h('div', { class: 'tl' },
      h('div', { class: 'tl-bar' },
        h('div', { class: 'legend' },
          h('span', { class: 'lg' }, h('i', { class: 'mk fh' }), 'Forehand'),
          h('span', { class: 'lg' }, h('i', { class: 'mk bh' }), 'Backhand'),
          h('span', { class: 'lg' }, h('i', { class: 'mk fh ring' }), 'Something to fix'),
          farLegend,
          sideLegend,
          h('span', { class: 'lg' }, h('i', { class: 'rl' }), 'Rally')),
        h('div', { class: 'tl-zoom' }, zoomLabel, zoomOutB, zoomInB, fitB)),
      scroller);
    let col = null;
    function readColors() {
      const cs = getComputedStyle(main), g = (n) => cs.getPropertyValue(n).trim();
      col = { fh: g('--fh'), bh: g('--bh'), warn: g('--warn'), text: g('--text'), faint: g('--faint'), line: g('--line'), rally: g('--accent-soft'), rallyLine: g('--rally-line'), side: g('--side'), sideFar: g('--side-far'), bg: g('--surface-2') };
      dirty = true;
    }
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', readColors);
    cleanups.push(() => mq.removeEventListener('change', readColors));
    const maxZoom = () => Math.max(1, dur / 15);
    const innerW = () => Math.max(1, scroller.clientWidth * zoom - PAD * 2);
    const xOf = (t) => PAD + (t / dur) * innerW() - scroller.scrollLeft;
    const tOf = (x) => clamp((x + scroller.scrollLeft - PAD) / innerW(), 0, 1) * dur;
    const dotR = () => clamp((innerW() / Math.max(1, shots.length)) * 0.42, 2.6, 5.5);
    const shotLabel = (sh) => `Shot ${sh.n}, ${sh.side}, at ${fmtTime(sh.t)}${sh.court_side === 'far' ? '. On the far side of the net, not measured' : sh.far ? '. Too far from the camera to measure' : sh.flags?.length ? '. To fix: ' + sh.flags.map((f) => FLAGS[f]?.label || f).join(', ') : ''}`;
    function buildMarkers() { farLegend.hidden = !shots.some((x) => x.far); sideLegend.hidden = !(Array.isArray(R.sides) && R.sides.length); dirty = true; }
    function buildTicks() { dirty = true; }
    function drawTimeline(t) {
      if (!col) readColors();
      const w = scroller.clientWidth, dpr = window.devicePixelRatio || 1;
      if (!w) return;
      if (tlCanvas.width !== Math.round(w * dpr) || tlCanvas.height !== Math.round(TLH * dpr)) {
        tlCanvas.width = Math.round(w * dpr); tlCanvas.height = Math.round(TLH * dpr);
        tlCanvas.style.width = `${w}px`; tlCanvas.style.height = `${TLH}px`;
      }
      const c = tctx;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, TLH);
      const pxPerSec = innerW() / dur;
      const stepS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900].find((x) => x * pxPerSec >= 64) || 1800;
      c.font = '10.5px ui-sans-serif, -apple-system, system-ui, sans-serif';
      c.textBaseline = 'top';
      for (let tt = Math.floor(tOf(0) / stepS) * stepS; tt <= dur + 0.001 && xOf(tt) < w + 2; tt += stepS) {
        const x = Math.round(xOf(tt)) + 0.5;
        c.strokeStyle = col.line; c.lineWidth = 1; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, TLH); c.stroke();
        if ((dur - tt) * pxPerSec > 34 || tt === 0) { c.fillStyle = col.faint; c.fillText(fmtTime(tt), x + 5, 3); }
      }
      for (const r of R.rallies || []) {
        const x0 = xOf(r.start), x1 = Math.max(x0 + 3, xOf(r.end));
        if (x1 < 0 || x0 > w) continue;
        c.beginPath(); c.roundRect(x0, 20, x1 - x0, 52, 5);
        c.fillStyle = col.rally; c.fill(); c.strokeStyle = col.rallyLine; c.lineWidth = 1; c.stroke();
      }
      // which side of the net he was on: solid = the phone's side, hatched = far side, nothing = not in the picture
      for (const sd of Array.isArray(R.sides) ? R.sides : []) {
        if (sd[2] !== 'near' && sd[2] !== 'far') continue;
        const x0 = Math.max(-8, xOf(sd[0])), x1 = Math.min(w + 8, Math.max(xOf(sd[0]) + 1, xOf(sd[1])));
        if (x1 < 0 || x0 > w) continue;
        if (sd[2] === 'near') { c.fillStyle = col.side; c.fillRect(x0, 77, x1 - x0, 5); continue; }
        c.save();
        c.beginPath(); c.rect(x0, 77, x1 - x0, 5); c.clip();
        c.fillStyle = col.sideFar; c.fillRect(x0, 77, x1 - x0, 5);
        c.strokeStyle = col.side; c.lineWidth = 1.2; c.beginPath();
        for (let x = Math.floor(x0 / 5) * 5 - 5; x < x1 + 5; x += 5) { c.moveTo(x, 83); c.lineTo(x + 6, 76); }
        c.stroke(); c.restore();
      }
      const r = dotR();
      for (let i = 0; i < shots.length; i++) {
        const sh = shots[i], x = xOf(sh.t);
        if (x < -12 || x > w + 12 || i === cur) continue;
        drawDot(c, sh, x, r, false);
      }
      if (shots[cur]) { const x = xOf(shots[cur].t); if (x > -12 && x < w + 12) drawDot(c, shots[cur], x, Math.max(r, 5), true); }
      const px = xOf(t);
      c.fillStyle = col.text;
      c.fillRect(px - 1, 0, 2, TLH);
      c.beginPath(); c.moveTo(px - 6, 0); c.lineTo(px + 6, 0); c.lineTo(px, 8); c.closePath(); c.fill();
    }
    function drawDot(c, sh, x, r, on) {
      const y = LANE[sh.side] ?? LANE.forehand;
      const colr = sh.side === 'backhand' ? col.bh : col.fh;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
      if (sh.far) { c.fillStyle = col.bg; c.fill(); c.strokeStyle = col.faint; c.lineWidth = 1.5; c.stroke(); } else {
        c.fillStyle = colr; c.fill();
        if (sh.flags?.length) {
          c.lineWidth = r >= 4 ? 2 : 1.2; c.strokeStyle = col.warn;
          c.beginPath(); c.arc(x, y, r >= 4 ? r + 2.6 : r + 0.6, 0, Math.PI * 2); c.stroke();
        }
      }
      if (on) { c.strokeStyle = col.text; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r + 6, 0, Math.PI * 2); c.stroke(); }
    }
    function shotAt(e) {
      const rc = tlCanvas.getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top;
      const reach = Math.max(dotR() + 3, 7);
      let best = null, bd = reach;
      for (const sh of shots) {
        const d = Math.abs(xOf(sh.t) - x);
        if (d <= bd && Math.abs(y - (LANE[sh.side] ?? LANE.forehand)) <= 11) { bd = d; best = sh; }
      }
      return best;
    }
    function setZoom(z, centerT) {
      zoom = clamp(z, 1, maxZoom());
      const ct = centerT ?? video.currentTime;
      const rel = clamp(xOf(ct) / Math.max(1, scroller.clientWidth), 0.1, 0.9);
      track.style.width = `${zoom * 100}%`;
      scroller.scrollLeft = PAD + (ct / dur) * innerW() - rel * scroller.clientWidth;
      zoomLabel.textContent = zoom <= 1.001 ? 'Showing the whole video' : `Showing ${fmtLength(dur / zoom)} at a time`;
      zoomOutB.disabled = fitB.disabled = zoom <= 1.001;
      zoomInB.disabled = zoom >= maxZoom() - 0.001;
      dirty = true;
    }
    scroller.addEventListener('scroll', () => { dirty = true; }, { passive: true });
    ro.observe(scroller);
    scroller.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), tOf(e.clientX - tlCanvas.getBoundingClientRect().left));
    }, { passive: false });
    const timeAtX = (clientX) => tOf(clientX - tlCanvas.getBoundingClientRect().left);
    tlCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const sh = shotAt(e);
      if (sh) { goShot(sh); return; }
      scrubbing = true;
      tlCanvas.setPointerCapture(e.pointerId);
      userSeek(timeAtX(e.clientX));
    });
    tlCanvas.addEventListener('pointermove', (e) => {
      if (scrubbing) { seek(timeAtX(e.clientX)); return; }
      const sh = shotAt(e);
      tlCanvas.title = sh ? shotLabel(sh) : '';
      tlCanvas.style.cursor = sh ? 'pointer' : '';
    });
    for (const ev of ['pointerup', 'pointercancel']) tlCanvas.addEventListener(ev, () => { scrubbing = false; });
    function updatePlayhead(t) {
      if (zoom > 1.001 && !scrubbing) {
        const px = PAD + (t / dur) * innerW(), sl = scroller.scrollLeft, cw = scroller.clientWidth;
        if (px < sl + 8 || px > sl + cw - 24) scroller.scrollLeft = px - cw * 0.15;
      }
      drawTimeline(t);
    }

    /* ---------- current shot tracking ---------- */
    function updateCurrent(t) {
      const i = currentIndex(t);
      if (i === cur) return;
      cur = i;
      dirty = true;
      if (tab === 'shot') renderShot();
      if (tableRows) tableRows.forEach((tr, n) => tr.classList.toggle('on', shots[cur] && n === shots[cur].n));
      if (courtRefs) courtRefs.mark(shots[cur]?.n);
    }

    /* ---------- panel + tabs ---------- */
    const TABS = [['coach', 'Coach'], ['shot', 'This shot'], ['stats', 'Numbers'], ['court', 'Court'], ['shots', 'All shots']];
    const panelBody = h('div', { class: 'panel-body', role: 'tabpanel', tabindex: '0' });
    const tabBtns = TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, class: 'tab', 'aria-selected': 'false', tabindex: '-1', text: label, onclick: () => setTab(id) }));
    const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'What to look at' }, tabBtns);
    tablist.addEventListener('keydown', (e) => {
      const i = TABS.findIndex(([id]) => id === tab);
      const j = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : -1;
      if (j < 0 || !e.target.matches(':focus-visible')) return;
      e.preventDefault(); e.stopPropagation();
      setTab(TABS[j][0]); tabBtns[j].focus();
    });
    function setTab(id, keepCalib) {
      if (calib && id !== 'court' && !keepCalib) stopCalib();
      tab = TABS.some(([x]) => x === id) ? id : 'coach';
      store.set('tab', tab);
      tabBtns.forEach((b, i) => { const on = TABS[i][0] === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
      panelBody.setAttribute('aria-labelledby', `tab-${tab}`);
      renderTab();
      panelBody.scrollTop = 0;
    }
    function renderTab() {
      courtRefs = null; shotRefs = null; tableRows = null;
      panelBody.className = `panel-body tab-${tab}`;
      ({ coach: renderCoach, shot: renderShot, stats: renderStats, court: renderCourt, shots: renderTable })[tab]();
    }

    /* ---------- coach ---------- */
    function watchButtons(ins) {
      const bad = (ins.examples?.bad || []).map(byN).filter(Boolean), good = (ins.examples?.good || []).map(byN).filter(Boolean);
      if (!bad.length && !good.length) return null;
      return h('div', { class: 'watch' },
        bad.length ? h('button', { type: 'button', class: 'btn watch-b bad', onclick: () => playQueue(bad, 'Where it went wrong') }, icon('play', 15), h('span', {}, 'Watch where it went wrong', h('small', { text: `${plural(bad.length, 'shot')} in slow motion` }))) : null,
        good.length ? h('button', { type: 'button', class: 'btn watch-b good', onclick: () => playQueue(good, 'Where it went right') }, icon('play', 15), h('span', {}, 'Watch where it went right', h('small', { text: `${plural(good.length, 'shot')} in slow motion` }))) : null);
    }
    function renderCoach() {
      const ins = R.insights || [];
      const kids = [];
      const ss = R.side_share;
      const hasShare = ss && isNum(ss.near);
      if (hasShare ? ss.near < 60 : isNum(R.valid_frames_pct) && R.valid_frames_pct < 50) {
        const why = hasShare
          ? `You were on the phone’s side ${Math.round(ss.near)}% of the time, on the far side ${Math.round(ss.far || 0)}%, out of the picture ${Math.round(ss.none || 0)}%. Only the time on the phone’s side can be measured properly.`
          : R.valid_frames_pct < 5 ? 'You were hardly ever in the picture in this video, so there was almost nothing to measure.' : `You were in the picture for about ${Math.round(R.valid_frames_pct)}% of this video, so only those parts could be measured.`;
        kids.push(h('div', { class: 'callout tips' }, icon('film', 18), h('div', {},
          h('strong', { text: 'Tips for filming next time' }),
          h('p', { text: `${why} That happens. Next time:` }),
          h('ul', { class: 'drills' },
            h('li', { text: 'Put the phone high on the back glass, in the middle.' }),
            h('li', { text: 'Point it at the net.' }),
            h('li', { text: 'Check that your whole half of the court is in the picture before you start.' })))));
      }
      const weak = shots.length > 0 && nMeasured() < 5;
      if (weak) {
        kids.push(h('div', { class: 'callout warn' }, icon('alert', 18), h('div', {},
          h('strong', { text: 'This video wasn’t easy to read' }),
          h('p', { text: `Only ${plural(nMeasured(), 'shot')} could be measured, so take the advice below with a pinch of salt. Next time: whole body in the picture, phone still.` }))));
      }
      if (!ins.length) {
        kids.push(h('section', { class: 'fix-card' },
          h('p', { class: 'eyebrow', text: 'The one thing to work on' }),
          h('h2', { text: shots.length ? 'Nothing clearly off this time' : 'No shots were found in this video' }),
          h('p', { class: 'fix-text', text: shots.length ? 'The basics measured here all look fine in this video. Keep doing what you’re doing, and compare with your next video.' : 'Make sure your whole body is in the picture and the phone is still, then film again.' })));
      } else {
        const a = ins[0];
        kids.push(h('section', { class: 'fix-card', 'aria-labelledby': 'fix-title' },
          h('p', { class: 'eyebrow', text: 'The one thing to work on' }),
          h('h2', { id: 'fix-title', text: a.title }),
          h('p', { class: 'fix-text', text: a.fix }),
          a.cue ? h('div', { class: 'cue' }, h('span', { class: 'cue-l', text: 'Say it in your head as you play' }), h('p', { class: 'cue-t', text: `“${a.cue}”` })) : null,
          a.why ? h('div', { class: 'fix-sec' }, h('h3', { text: 'Why this one' }), h('p', { text: a.why })) : null,
          a.drills?.length ? h('div', { class: 'fix-sec' }, h('h3', { text: 'Ask your coach for' }), h('ul', { class: 'drills' }, a.drills.map((d) => h('li', { text: d })))) : null,
          watchButtons(a)));
      }
      kids.push(h('section', { class: 'sec' },
        h('h3', { class: 'sec-h', text: 'Already good' }),
        (R.good || []).length
          ? h('ul', { class: 'good-list' }, R.good.map((g) => h('li', {}, icon('check', 16, 2.4), h('span', { text: g }))))
          : h('p', { class: 'muted', text: 'Nothing stands out as solid yet. That’s normal at the start: fix one thing at a time and this list fills up.' })));
      if (ins.length > 1) {
        kids.push(h('section', { class: 'sec' },
          h('h3', { class: 'sec-h', text: 'Next things to work on' }),
          h('p', { class: 'muted small', text: 'For later. One fix at a time works best.' }),
          h('div', { class: 'nexts' }, ins.slice(1).map((x, i) => h('details', { class: 'next' },
            h('summary', {}, h('span', { class: 'next-n', text: String(i + 2) }), h('span', { class: 'next-t', text: x.title })),
            h('div', { class: 'next-body' },
              h('p', { text: x.fix }),
              x.cue ? h('p', { class: 'next-cue', text: `“${x.cue}”` }) : null,
              x.why ? h('p', { class: 'muted', text: x.why }) : null,
              x.drills?.length ? h('ul', { class: 'drills' }, x.drills.map((d) => h('li', { text: d }))) : null,
              watchButtons(x)))))));
      }
      kids.push(h('p', { class: 'limits' }, h('strong', { text: 'Good to know. ' }), R.limits || '', ' ', SIDE_NOTE));
      panelBody.replaceChildren(...kids);
    }

    /* ---------- this shot ---------- */
    function flagChips(sh) {
      if (sh.far) return h('span', { class: 'chip na', text: sh.court_side === 'far' ? 'Far side of the net: not measured' : 'Not measured' });
      if (!sh.flags?.length) return h('span', { class: 'chip ok' }, icon('check', 13, 2.6), 'Nothing to fix');
      return sh.flags.map((f) => h('span', { class: 'chip warn', title: FLAGS[f]?.tip || '', text: FLAGS[f]?.label || f }));
    }
    function metricRow(key, value, st, valueText, extra) {
      const m = METRICS[key];
      return h('div', { class: `mrow ${st}` },
        h('div', { class: 'mrow-top' }, h('span', { class: 'mrow-l', text: m.label }), rateChip(st)),
        h('div', { class: 'mrow-v' }, h('strong', { text: valueText }), h('span', { class: 'mrow-target', text: `aim for ${m.target}` })),
        gauge(key, value),
        h('p', { class: 'mrow-x', text: extra || m.explain }));
    }
    function renderShot() {
      if (tab !== 'shot') return;
      if (!shots.length) { panelBody.replaceChildren(stateBox({ ico: 'film', title: 'No shots found', text: 'This video has no shots to look at. Check that your whole body is in the picture.' })); return; }
      const i = Math.max(0, cur), sh = shots[i];
      const upcoming = cur < 0;
      const rh = sh.ready_hand_height;
      const readyWord = !isNum(rh) ? 'Not measured' : rh >= 0.5 ? 'Racket up in front of you' : rh >= 0.3 ? 'Racket at waist height' : 'Racket hanging low';
      const hopSt = sh.split_step ? 'good' : 'bad';
      const kids = [
        h('div', { class: 'shot-head' },
          h('div', {},
            h('p', { class: 'eyebrow', text: upcoming ? 'Coming up first' : 'The shot on screen' }),
            h('h2', {}, `Shot ${sh.n}`, h('span', { class: 'of', text: ` of ${shots.length}` }))),
          h('div', { class: 'shot-nav' },
            h('button', { type: 'button', class: 'ib', 'aria-label': 'Previous shot', disabled: i === 0, onclick: () => goShot(shots[i - 1]) }, icon('prev', 18)),
            h('button', { type: 'button', class: 'ib', 'aria-label': 'Next shot', disabled: i === shots.length - 1, onclick: () => goShot(shots[i + 1]) }, icon('next', 18)))),
        h('div', { class: 'shot-tags' },
          h('span', { class: `tag ${sh.side === 'backhand' ? 'bh' : 'fh'}`, text: sh.side === 'backhand' ? 'Backhand' : 'Forehand' }),
          h('span', { class: 'tag', text: `at ${fmtTime(sh.t)}` }),
          sh.zone ? h('span', { class: 'tag', text: ZONE_WORD[sh.zone]?.toLowerCase() || sh.zone }) : null),
        h('div', { class: 'chips' }, flagChips(sh)),
        h('div', { class: 'shot-actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => playQueue([sh], 'Slow motion') }, icon('slow', 16), 'Replay in slow motion'),
          h('button', { type: 'button', class: 'btn', onclick: () => goShot(sh) }, icon('play', 15), 'Play at normal speed')),
        sh.far ? h('div', { class: 'callout' }, icon('film', 18), h('div', {},
          h('strong', { text: sh.court_side === 'far' ? 'You were on the far side of the net here: too small in the picture to measure.' : 'Too far from the camera to measure this one' }),
          h('p', { text: `${sh.court_side === 'far' ? 'After you switched ends the phone stayed where it was, so there are no numbers for this shot.' : 'You were small in the picture or partly hidden here (near the net, or half out of the frame), so there are no numbers for this shot.'} You can still watch it. It doesn’t count in your averages or in the coach’s advice.` }))) : null,
        sh.far ? null : h('div', { class: 'mrows' },
          metricRow('ready_hand_height', rh, rate('ready_hand_height', rh), readyWord,
            `Before the ball came: your racket hand ${isNum(rh) ? `was at ${fmtNum(rh, 2)} (0 is hip height, about 1 is chest height)` : 'couldn’t be seen'}${isNum(sh.ready_knee_bend_deg) ? `, knees bent ${fmtNum(sh.ready_knee_bend_deg)}° (aim for 15–30°)` : ''}.`),
          h('div', { class: `mrow ${hopSt}` },
            h('div', { class: 'mrow-top' }, h('span', { class: 'mrow-l', text: 'Small hop before the ball' }), rateChip(hopSt, sh.split_step ? 'Yes' : 'Not seen')),
            h('div', { class: 'mrow-v' }, h('strong', { text: sh.split_step ? (isNum(sh.split_step_lead_s) ? `Hopped ${fmtNum(sh.split_step_lead_s, 2)} s before the hit` : 'You hopped') : 'No hop' }), h('span', { class: 'mrow-target', text: 'aim: 0.3–0.6 s before' })),
            h('p', { class: 'mrow-x', text: 'A tiny hop as the other player hits, so you land ready to move either way. Coaches call it the split-step. A very small hop can be missed by the camera.' })),
          metricRow('turned_early_s', sh.turned_early_s, rate('turned_early_s', sh.turned_early_s), isNum(sh.turned_early_s) ? `${fmtNum(sh.turned_early_s, 2)} s before the hit` : 'Not measured'),
          metricRow('knee_bend_deg', sh.knee_bend_deg, rate('knee_bend_deg', sh.knee_bend_deg), fmtMetric('knee_bend_deg', sh.knee_bend_deg)),
          isNum(sh.contact_forward) ? h('div', { class: `mrow ${sh.contact_forward > 0 ? 'good' : 'bad'}` },
            h('div', { class: 'mrow-top' }, h('span', { class: 'mrow-l', text: 'Hit in front of the body' }), rateChip(sh.contact_forward > 0 ? 'good' : 'bad')),
            h('div', { class: 'mrow-v' }, h('strong', { text: sh.contact_forward > 0 ? 'In front' : 'Beside or behind you' })),
            h('p', { class: 'mrow-x', text: 'Meet the ball ahead of your front foot. Only measured when the phone is at the side.' })) : null),
        h('p', { class: 'hint', text: SIDE_NOTE }),
      ];
      panelBody.replaceChildren(...kids.filter(Boolean));
    }

    /* ---------- numbers ---------- */
    function stripPlot(key, list) {
      const m = METRICS[key];
      const vals = list.filter((sh) => isNum(sh[key]));
      if (!vals.length) return h('p', { class: 'muted small', text: 'Not measured in this video.' });
      const lo = Math.min(m.min, ...vals.map((x) => x[key])), hi = Math.max(m.max, ...vals.map((x) => x[key]));
      const W = 320, pad = 8, r = vals.length > 150 ? 2.4 : vals.length > 60 ? 3 : 4;
      const X = (v) => pad + ((v - lo) / (hi - lo)) * (W - pad * 2);
      const placed = [];
      const maxLevels = 7;
      const pts = [...vals].sort((a, b) => a[key] - b[key]).map((sh) => {
        const x = X(sh[key]);
        let lvl = 0;
        for (; lvl < maxLevels; lvl++) if (!placed.some((p) => p.lvl === lvl && Math.abs(p.x - x) < r * 2 + 0.6)) break;
        if (lvl === maxLevels) lvl = Math.floor(Math.random() * maxLevels);
        placed.push({ x, lvl });
        return { sh, x, lvl };
      });
      const levels = Math.max(...pts.map((p) => p.lvl)) + 1;
      const H = levels * (r * 2 + 1) + 8;
      const base = H - 2 - r;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'strip', role: 'group', 'aria-label': `${m.short} for each shot. Click a dot to watch that shot.` },
        s('rect', { x: X(Math.max(lo, m.lo)), y: 0, width: Math.max(0, X(Math.min(hi, m.hi)) - X(Math.max(lo, m.lo))), height: H, rx: 3, class: 'strip-band' }),
        s('line', { x1: pad, x2: W - pad, y1: H, y2: H, class: 'strip-axis' }));
      for (const p of pts) {
        const c = s('circle', { cx: p.x.toFixed(1), cy: (base - p.lvl * (r * 2 + 1)).toFixed(1), r, class: `strip-d ${p.sh.side === 'backhand' ? 'bh' : 'fh'} ${rate(key, p.sh[key])}`, tabindex: '-1', role: 'button', 'aria-label': `Shot ${p.sh.n}: ${fmtMetric(key, p.sh[key])}` },
          s('title', { text: `Shot ${p.sh.n} · ${fmtMetric(key, p.sh[key])} · ${fmtTime(p.sh.t)}` }));
        c.addEventListener('click', () => goShot(p.sh));
        svg.append(c);
      }
      return h('div', { class: 'strip-wrap' }, svg, h('div', { class: 'strip-ax', 'aria-hidden': 'true' }, h('span', { text: `${fmtNum(lo, m.digits)}${m.unit}` }), h('span', { text: 'each dot is one shot' }), h('span', { text: `${fmtNum(hi, m.digits)}${m.unit}` })));
    }
    function renderStats() {
      const med = R.medians || {};
      const fh = shots.filter((x) => x.side === 'forehand').length;
      const bh = shots.filter((x) => x.side === 'backhand').length;
      const total = shots.length;
      const nm = nMeasured();
      if (!total) { panelBody.replaceChildren(stateBox({ ico: 'chart', title: 'No numbers yet', text: 'No shots were found in this video.' })); return; }
      const rl = R.rallies || [];
      const longest = rl.reduce((a, r) => Math.max(a, r.shots || 0), 0);
      const M = med[statsSide] || {};
      const list = measured().filter((x) => statsSide === 'all' || x.side === statsSide);
      const hopPct = isNum(M.split_step_pct) ? M.split_step_pct : (list.length ? (100 * list.filter((x) => x.split_step).length) / list.length : null);
      const kids = [
        h('div', { class: 'tiles' },
          h('div', { class: 'tile' }, h('span', { class: 'tile-n', text: String(total) }), h('span', { class: 'tile-l', text: (total === 1 ? 'shot' : 'shots') + (nm < total ? `, ${nm} measured` : '') })),
          h('div', { class: 'tile' }, h('span', { class: 'tile-n', text: String(rl.length) }), h('span', { class: 'tile-l', text: rl.length === 1 ? 'rally' : 'rallies' })),
          h('div', { class: 'tile' }, h('span', { class: 'tile-n', text: String(longest) }), h('span', { class: 'tile-l', text: 'shots in your longest rally' }))),
        h('div', { class: 'split', role: 'img', 'aria-label': `${fh} forehands and ${bh} backhands` },
          h('div', { class: 'split-bar' }, h('i', { class: 'fh', style: `flex:${fh || 0.001}` }), h('i', { class: 'bh', style: `flex:${bh || 0.001}` })),
          h('div', { class: 'split-l' }, h('span', {}, h('i', { class: 'mk fh' }), `${plural(fh, 'forehand')} (${Math.round((100 * fh) / total)}%)`), h('span', {}, h('i', { class: 'mk bh' }), `${plural(bh, 'backhand')} (${Math.round((100 * bh) / total)}%)`))),
        h('div', { class: 'stats-filter' },
          h('h3', { class: 'sec-h', text: 'Your typical shot against the target' }),
          segmented('Which shots to count', [['all', 'All'], ['forehand', 'Forehands'], ['backhand', 'Backhands']], statsSide, (v) => { statsSide = v; renderStats(); })),
        h('p', { class: 'muted small', text: `The big number is your middle value: half your shots were above it, half below. The shaded band is the target. Each dot is one shot: click it to watch.${nm < total ? ` Only the ${nm} measured shots are counted: the other ${total - nm} were too far from the camera.` : ''}` }),
      ];
      if (!list.length) kids.push(h('p', { class: 'muted', text: statsSide === 'all' ? 'No shot was close enough to the camera to measure.' : `No measured ${statsSide}s in this video.` }));
      else {
        // hop: percentage + one square per shot
        const hopSt = rate('split_step_pct', hopPct);
        kids.push(h('div', { class: `stat ${hopSt}` },
          h('div', { class: 'stat-top' }, h('h4', { text: METRICS.split_step_pct.label }), rateChip(hopSt)),
          h('div', { class: 'stat-v' }, h('strong', { text: fmtMetric('split_step_pct', hopPct) }), h('span', { text: `of shots · aim for ${METRICS.split_step_pct.target}` })),
          gauge('split_step_pct', hopPct),
          h('div', { class: `hops${list.length > 120 ? ' dense' : ''}` }, list.map((sh) => h('button', { type: 'button', tabindex: '-1', class: `hop ${sh.split_step ? 'yes' : 'no'}`, title: `Shot ${sh.n}: ${sh.split_step ? 'hopped' : 'no hop'}`, 'aria-label': `Shot ${sh.n}: ${sh.split_step ? 'hopped' : 'no hop'}`, onclick: () => goShot(sh) }))),
          h('p', { class: 'stat-x', text: `${METRICS.split_step_pct.explain} Each square is one shot, in order: filled means you hopped.` })));
        for (const key of ['ready_hand_height', 'turned_early_s', 'knee_bend_deg', 'ready_knee_bend_deg', 'shoulder_turn_deg']) {
          const m = METRICS[key], v = M[key], st = rate(key, v);
          kids.push(h('div', { class: `stat ${st}` },
            h('div', { class: 'stat-top' }, h('h4', { text: m.label }), rateChip(st)),
            h('div', { class: 'stat-v' }, h('strong', { text: fmtMetric(key, v) }), h('span', { text: `typical · aim for ${m.target}` })),
            gauge(key, v),
            stripPlot(key, list),
            h('p', { class: 'stat-x', text: m.explain })));
        }
      }
      panelBody.replaceChildren(...kids);
    }

    /* ---------- court ---------- */
    function pathAt(t) {
      const P = R.court?.path;
      if (!P || !P.length) return null;
      let lo = 0, hi = P.length - 1;
      if (t <= P[0][0]) return t < P[0][0] - 1 ? null : P[0];
      if (t >= P[hi][0]) return t > P[hi][0] + 1 ? null : P[hi];
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid][0] <= t) lo = mid; else hi = mid; }
      const a = P[lo], b = P[hi], gap = b[0] - a[0];
      if (gap > 1.5) return null;
      const f = gap ? (t - a[0]) / gap : 0;
      return [t, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, lo];
    }
    function courtLines(extra) {
      // 10 m wide, 10 m deep. Net at the top, back glass at the bottom. svg y = 10 - metres from the back.
      return [
        s('rect', { x: 0, y: 0, width: 10, height: 10, rx: 0.12, class: 'ct-floor' }),
        extra,
        s('rect', { x: 0, y: 0, width: 10, height: 10, rx: 0.12, class: 'ct-wall' }),
        s('line', { x1: 0, x2: 10, y1: 6.95, y2: 6.95, class: 'ct-line' }),
        s('line', { x1: 5, x2: 5, y1: 0, y2: 6.95, class: 'ct-line' }),
        s('line', { x1: -0.25, x2: 10.25, y1: 0, y2: 0, class: 'ct-net' }),
      ];
    }
    function renderCourt() {
      if (calib) return renderCalib();
      const C = R.court;
      if (!C) {
        panelBody.replaceChildren(h('div', { class: 'court-intro' },
          h('div', { class: 'court-mini', 'aria-hidden': 'true' }, s('svg', { viewBox: '-0.8 -0.8 11.6 11.6' }, courtLines())),
          h('h2', { text: 'See where you stand on the court' }),
          h('p', { text: 'Show the app where the four corners of your half are in the video. It takes four clicks, once per video. Then you get a map of where you spent your time, how far you ran and where each shot was hit.' }),
          h('button', { type: 'button', class: 'btn primary', onclick: () => startCalib() }, 'Mark the four corners'),
          stage.classList.contains('failed') ? h('p', { class: 'hint', text: 'The video has to play for this. Open the page in Safari first.' }) : null));
        return;
      }
      const hm = C.heatmap || [];
      const mx = Math.max(0.0001, ...hm.flat());
      const cells = [];
      hm.forEach((row, ry) => row.forEach((v, cx) => { if (v > 0) cells.push(s('rect', { x: cx, y: 10 - ry - 1, width: 1.01, height: 1.01, class: 'ct-heat', 'fill-opacity': (Math.pow(v / mx, 1.3) * 0.7).toFixed(3) })); }));
      const trail = s('polyline', { class: 'ct-trail', points: '' });
      const me = s('g', { class: 'ct-me', visibility: 'hidden' }, s('circle', { r: 0.42, class: 'ct-me-halo' }), s('circle', { r: 0.2, class: 'ct-me-dot' }));
      const dots = new Map();
      const dotEls = shots.filter((sh) => Array.isArray(sh.pos)).map((sh) => {
        const label = `Shot ${sh.n}, ${sh.side}, ${ZONE_WORD[sh.zone]?.toLowerCase() || ''}, at ${fmtTime(sh.t)}`;
        const c = s('circle', { cx: clamp(sh.pos[0], -0.3, 10.3), cy: clamp(10 - sh.pos[1], -0.3, 10.3), r: 0.19, class: `ct-shot ${sh.side === 'backhand' ? 'bh' : 'fh'}${sh.flags?.length ? ' ring' : ''}${sh.far ? ' far' : ''}`, tabindex: '-1', role: 'button', 'aria-label': label }, s('title', { text: label }));
        c.addEventListener('click', () => goShot(sh));
        dots.set(sh.n, c);
        return c;
      });
      const svg = s('svg', { viewBox: '-1.1 -1 12.2 12.2', class: 'court-svg', role: 'group', 'aria-label': 'Your half of the court seen from above. The net is at the top, the back glass at the bottom.' },
        courtLines(s('g', {}, cells)),
        s('text', { x: 5, y: -0.42, class: 'ct-label', 'text-anchor': 'middle', text: 'NET' }),
        s('text', { x: 5, y: 10.82, class: 'ct-label', 'text-anchor': 'middle', text: 'BACK GLASS' }),
        trail, s('g', {}, dotEls), me);
      const z = C.zones || {};
      const midSt = rate('middle_pct', z.middle);
      const zoneTile = (k, st) => h('div', { class: `tile zone ${st || ''}` }, h('span', { class: 'tile-n', text: `${fmtNum(z[k], 0)}%` }), h('span', { class: 'tile-l', text: ZONE_WORD[k].toLowerCase() }),
        C.shots_in_zone ? h('span', { class: 'tile-s', text: plural(C.shots_in_zone[k] || 0, 'shot') }) : null);
      const followBtn = h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(followDot), onclick: () => { followDot = !followDot; store.set('followDot', followDot); followBtn.setAttribute('aria-pressed', String(followDot)); dirty = true; } }, h('span', { class: 'me-key', 'aria-hidden': 'true' }), 'Show me moving with the video');
      panelBody.replaceChildren(
        h('div', { class: 'court-top' },
          h('div', { class: 'court-fig' }, svg),
          h('div', { class: 'court-side' },
            h('h3', { class: 'sec-h', text: 'Where you spent your time' }),
            h('div', { class: 'tiles zones' }, zoneTile('net'), zoneTile('middle', midSt), zoneTile('back')),
            h('div', { class: 'zonebar', 'aria-hidden': 'true' }, h('i', { class: 'zb-back', style: `flex:${z.back || 0.001}` }), h('i', { class: `zb-mid ${midSt}`, style: `flex:${z.middle || 0.001}` }), h('i', { class: 'zb-net', style: `flex:${z.net || 0.001}` })),
            h('p', { class: `zone-note ${midSt}` }, rateChip(midSt, midSt === 'good' ? 'Good' : midSt === 'near' ? 'A bit too much middle' : 'Too much time in the middle'),
              h('span', { text: ' In padel you want to be at the net or at the back. The middle is where balls land at your feet: aim for under 30% there.' })),
            h('div', { class: 'tile wide' }, h('span', { class: 'tile-n', text: isNum(C.distance_m) ? `${Math.round(C.distance_m)} m` : '–' }), h('span', { class: 'tile-l', text: `covered on foot${R.duration_s ? ` in ${fmtLength(R.duration_s)}` : ''}` })))),
        h('div', { class: 'court-foot' },
          h('div', { class: 'legend' },
            h('span', { class: 'lg' }, h('i', { class: 'mk fh' }), 'Forehand'),
            h('span', { class: 'lg' }, h('i', { class: 'mk bh' }), 'Backhand'),
            h('span', { class: 'lg' }, h('i', { class: 'mk fh ring' }), 'Something to fix'),
            h('span', { class: 'lg' }, h('i', { class: 'heat-key' }), 'Brighter = more time there')),
          h('div', { class: 'court-actions' }, followBtn,
            h('button', { type: 'button', class: 'btn small', onclick: () => startCalib(R.settings?.corners) }, 'Redo the corners')),
          h('p', { class: 'muted small', text: `Click a dot to watch that shot. This map only covers the time you were on the phone’s side of the net${R.side_share && isNum(R.side_share.far) && R.side_share.far > 0 ? ` (${Math.round(R.side_share.near)}% of the video)` : ''}. Your position is measured from your feet, so it can be a little off when they are hidden.` })));
      let marked = null;
      courtRefs = {
        update(t) {
          const p = followDot ? pathAt(t) : null;
          if (!p) { me.setAttribute('visibility', 'hidden'); trail.setAttribute('points', ''); return; }
          me.setAttribute('visibility', 'visible');
          me.setAttribute('transform', `translate(${clamp(p[1], -0.4, 10.4).toFixed(2)} ${clamp(10 - p[2], -0.4, 10.4).toFixed(2)})`);
          const P = C.path, pts = [];
          for (let i = p[3] ?? 0; i >= 0 && t - P[i][0] <= 4; i--) { if (i < (p[3] ?? 0) && P[i + 1][0] - P[i][0] > 1.5) break; pts.unshift(`${P[i][1].toFixed(2)},${(10 - P[i][2]).toFixed(2)}`); }
          pts.push(`${p[1].toFixed(2)},${(10 - p[2]).toFixed(2)}`);
          trail.setAttribute('points', pts.join(' '));
        },
        mark(n) { marked?.classList.remove('on'); marked = dots.get(n) || null; marked?.classList.add('on'); },
      };
      courtRefs.mark(shots[cur]?.n);
      dirty = true;
    }

    /* ---------- court calibration ---------- */
    const calPts = () => calib.hist[calib.hi];
    function startCalib(existing) {
      if (stage.classList.contains('failed')) { toast('The video has to play to mark the corners. Open this page in Safari.', 'error'); return; }
      endQueue(true);
      video.pause();
      const start = Array.isArray(existing) && existing.length === 4 ? existing.map((p) => [p[0], p[1]]) : [];
      calib = { hist: [start], hi: 0, drag: -1, saving: false, error: null, redo: !!start.length };
      stage.classList.add('calibrating');
      setTab('court', true);
      dirty = true;
    }
    function stopCalib() {
      calib = null;
      stage.classList.remove('calibrating');
      calibHint.hidden = true;
      dirty = true;
    }
    function commit(pts) { calib.hist = calib.hist.slice(0, calib.hi + 1); calib.hist.push(pts); calib.hi++; calib.error = null; renderCalib(); dirty = true; }
    function drawCalib(c) {
      const pts = calPts();
      const X = (p) => c.x + p[0] * c.w, Y = (p) => c.y + p[1] * c.h;
      ctx.fillStyle = 'rgba(6,10,16,.28)';
      ctx.fillRect(c.x, c.y, c.w, c.h);
      if (pts.length > 1) {
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
        if (pts.length === 4) { ctx.closePath(); ctx.fillStyle = 'rgba(217,240,63,.14)'; ctx.fill(); }
        ctx.strokeStyle = 'rgba(8,12,18,.7)'; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = '#d9f03f'; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.font = '700 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      pts.forEach((p, i) => {
        ctx.beginPath(); ctx.arc(X(p), Y(p), 12, 0, Math.PI * 2); ctx.fillStyle = '#d9f03f'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(8,12,18,.85)'; ctx.stroke();
        ctx.fillStyle = '#10151b'; ctx.fillText(String(i + 1), X(p), Y(p) + 0.5);
      });
    }
    function canvasPoint(e) {
      const r = stage.getBoundingClientRect(), c = contentRect();
      return { px: e.clientX - r.left, py: e.clientY - r.top, nx: (e.clientX - r.left - c.x) / c.w, ny: (e.clientY - r.top - c.y) / c.h, c };
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (!calib || calib.saving || e.button !== 0) return;
      e.preventDefault();
      const { px, py, nx, ny, c } = canvasPoint(e);
      const pts = calPts();
      const near = pts.findIndex((p) => Math.hypot(c.x + p[0] * c.w - px, c.y + p[1] * c.h - py) < 18);
      if (near >= 0) {
        calib.drag = near; calib.dragFrom = pts.map((p) => [...p]); calib.live = pts.map((p) => [...p]);
        calib.hist[calib.hi] = calib.live;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (pts.length >= 4) return;
      if (nx < -0.02 || nx > 1.02 || ny < -0.02 || ny > 1.02) return;
      commit([...pts, [clamp(nx, 0, 1), clamp(ny, 0, 1)]]);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!calib || calib.drag < 0) return;
      const { nx, ny } = canvasPoint(e);
      calib.live[calib.drag] = [clamp(nx, 0, 1), clamp(ny, 0, 1)];
      dirty = true;
    });
    for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => {
      if (!calib || calib.drag < 0) return;
      const moved = calib.live;
      calib.hist[calib.hi] = calib.dragFrom;
      calib.drag = -1;
      commit(moved);
    });
    function renderCalib() {
      if (tab !== 'court' || !calib) return;
      const pts = calPts();
      const n = pts.length, done = n === 4;
      calibHint.hidden = false;
      calibHint.textContent = done ? 'All four corners marked. Drag a number to fine-tune it.' : `Click corner ${n + 1} in the video: ${CORNERS[n].name.toLowerCase()}`;
      const mini = s('svg', { viewBox: '-1.6 -1.9 13.2 13.9', class: 'cal-svg', 'aria-hidden': 'true' },
        courtLines(),
        s('text', { x: 5, y: -1.05, class: 'ct-label', 'text-anchor': 'middle', text: 'NET' }),
        s('text', { x: 5, y: 11.7, class: 'ct-label', 'text-anchor': 'middle', text: 'BACK GLASS (NEAR THE PHONE)' }),
        CORNERS.map((c, i) => s('g', { class: `cal-c ${i < n ? 'done' : i === n ? 'next' : ''}`, transform: `translate(${c.at[0]} ${c.at[1]})` },
          i === n ? s('circle', { r: 1.25, class: 'cal-pulse' }) : null,
          s('circle', { r: 0.85 }),
          s('text', { y: 0.32, 'text-anchor': 'middle', text: String(i + 1) }))));
      const saveBtn = h('button', { type: 'button', class: 'btn primary', disabled: !done || calib.saving, onclick: saveCalib }, calib.saving ? [h('span', { class: 'spinner small', 'aria-hidden': 'true' }), 'Saving…'] : 'Save the corners');
      panelBody.replaceChildren(h('div', { class: 'cal' },
        h('p', { class: 'eyebrow', text: done ? 'Check and save' : `Corner ${n + 1} of 4` }),
        h('h2', { 'aria-live': 'polite', text: done ? 'Does the shape cover your half of the court?' : `Click the ${CORNERS[n].name.toLowerCase()} corner in the video` }),
        h('p', { class: 'cal-where', text: done ? 'The yellow shape on the video should sit on the floor of your half, from the back glass to the net. Drag any number to adjust it.' : `That is ${CORNERS[n].where}. If something hides it, click where the lines would meet.` }),
        h('div', { class: 'cal-row' },
          h('div', { class: 'cal-mini' }, mini),
          h('ol', { class: 'cal-list' }, CORNERS.map((c, i) => h('li', { class: i < n ? 'done' : i === n ? 'next' : '' }, h('span', { class: 'cal-n' }, i < n ? icon('check', 13, 3) : String(i + 1)), h('span', { text: c.name }))))),
        h('div', { class: 'cal-tools' },
          h('button', { type: 'button', class: 'btn small', disabled: calib.hi === 0 || calib.saving, onclick: () => { calib.hi--; calib.error = null; renderCalib(); dirty = true; } }, icon('undo', 16), 'Undo'),
          h('button', { type: 'button', class: 'btn small', disabled: calib.hi >= calib.hist.length - 1 || calib.saving, onclick: () => { calib.hi++; renderCalib(); dirty = true; } }, icon('redo', 16), 'Redo'),
          h('button', { type: 'button', class: 'btn small', disabled: !n || calib.saving, onclick: () => commit([]) }, 'Start over')),
        calib.error ? h('div', { class: 'callout warn', role: 'alert' }, icon('alert', 18), h('div', {}, h('strong', { text: 'The corners couldn’t be saved' }), h('p', { text: `${calib.error} Your four clicks are still here, so you can try again. If it keeps failing, check that the Padel Coach window is still open.` }))) : null,
        h('div', { class: 'cal-actions' }, saveBtn,
          h('button', { type: 'button', class: 'btn', disabled: calib.saving, onclick: () => { stopCalib(); renderTab(); } }, 'Cancel')),
        h('ul', { class: 'cal-tips' },
          h('li', { text: 'The video is paused. Use the timeline to find a moment where the corners are easy to see.' }),
          h('li', { text: 'Only your half of the court: from the glass behind you up to the net.' }))));
    }
    async function saveCalib() {
      const corners = calPts().map((p) => [+p[0].toFixed(4), +p[1].toFixed(4)]);
      calib.saving = true; calib.error = null;
      renderCalib();
      try {
        const r = await api('/api/settings', { name, corners });
        if (!alive) return;
        if (!r || !Array.isArray(r.shots)) throw new Error('The app sent back something unexpected.');
        setResult(r);
        stopCalib();
        buildMarkers(); cur = -2; updateCurrent(video.currentTime);
        subtitle();
        renderTab();
        toast(r.court ? 'Corners saved. Your court map is ready.' : 'Corners saved.');
      } catch (e) {
        if (!alive || !calib) return;
        calib.saving = false;
        calib.error = e instanceof TypeError ? 'Padel Coach didn’t answer.' : `(${e.message})`;
        renderCalib();
      }
    }

    /* ---------- all shots table ---------- */
    const COLS = [
      { key: 'n', label: '#', get: (x) => x.n, cell: (x) => String(x.n), num: true },
      { key: 't', label: 'Time', get: (x) => x.t, cell: (x) => fmtTime(x.t), num: true },
      { key: 'side', label: 'Shot', get: (x) => x.side, cell: (x) => h('span', { class: 'side' }, h('i', { class: `mk ${x.side === 'backhand' ? 'bh' : 'fh'}` }), x.side === 'backhand' ? 'Backhand' : 'Forehand') },
      { key: 'zone', label: 'Where', get: (x) => ({ back: 0, middle: 1, net: 2 })[x.zone] ?? -1, cell: (x) => (x.zone ? ({ back: 'Back', middle: 'Middle', net: 'Net' })[x.zone] : '–'), court: true },
      { key: 'ready_hand_height', label: 'Racket up', title: 'Racket hand height while waiting (0 = hips, about 1 = chest). Aim for 0.5 or more.', metric: true },
      { key: 'split_step', label: 'Hop', title: 'Small hop before the ball', get: (x) => (x.far ? -1 : x.split_step ? 1 : 0), cell: (x) => x.far ? h('span', { class: 'val na', text: '–' }) : h('span', { class: `val ${x.split_step ? 'good' : 'bad'}`, text: x.split_step ? 'Yes' : 'No' }) },
      { key: 'turned_early_s', label: 'Turned early', title: 'Seconds turned sideways before the hit. Aim for 0.5 or more.', metric: true },
      { key: 'knee_bend_deg', label: 'Knee bend', title: 'Knee bend when hitting. Aim for 25–45°.', metric: true },
      { key: 'flags', label: 'To fix', get: (x) => (x.far ? -1 : x.flags?.length || 0), cell: (x) => h('div', { class: 'chips tight' }, x.far ? h('span', { class: 'chip na', text: x.court_side === 'far' ? 'Far side of the net' : 'Too far to measure' }) : x.flags?.length ? x.flags.map((f) => h('span', { class: 'chip warn', title: FLAGS[f]?.tip || '', text: FLAGS[f]?.short || f })) : h('span', { class: 'muted', text: '–' })) },
    ];
    function renderTable() {
      if (!shots.length) { panelBody.replaceChildren(stateBox({ ico: 'film', title: 'No shots found', text: 'This video has no shots to list.' })); return; }
      const cols = COLS.filter((c) => !c.court || R.court);
      const get = (c, x) => (c.metric ? (isNum(x[c.key]) && !x.far ? x[c.key] : -Infinity) : c.get(x));
      const PAGE = 50, pages = Math.ceil(shots.length / PAGE);
      tpage = clamp(tpage, 0, pages - 1);
      const col = cols.find((c) => c.key === sort.key) || cols[0];
      const rows = [...shots].sort((a, b) => { const va = get(col, a), vb = get(col, b); return (va < vb ? -1 : va > vb ? 1 : a.n - b.n) * sort.dir; });
      tableRows = new Map();
      const thead = h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col', class: c.num || c.metric ? 'num' : '', 'aria-sort': sort.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
        h('button', { type: 'button', class: 'th-b', title: c.title || `Sort by ${c.label}`, onclick: () => { sort = { key: c.key, dir: sort.key === c.key ? -sort.dir : 1 }; tpage = 0; renderTable(); } }, h('span', { text: c.label }), h('span', { class: 'th-a', 'aria-hidden': 'true', text: sort.key === c.key ? (sort.dir > 0 ? '▲' : '▼') : '' }))))));
      const tbody = h('tbody', {}, rows.slice(tpage * PAGE, tpage * PAGE + PAGE).map((x) => {
        const tr = h('tr', { class: `${shots[cur] === x ? 'on' : ''}${x.far ? ' far' : ''}`, onclick: () => goShot(x) }, cols.map((c, ci) => {
          let content;
          if (c.metric) content = x.far ? h('span', { class: 'val na', text: '–' }) : h('span', { class: `val ${rate(c.key, x[c.key])}`, text: fmtMetric(c.key, x[c.key]) });
          else content = c.cell(x);
          if (ci === 0) content = h('button', { type: 'button', class: 'row-b', 'aria-label': `Watch shot ${x.n}`, onclick: (e) => { e.stopPropagation(); goShot(x); } }, icon('play', 11), String(x.n));
          return h('td', { class: c.num || c.metric ? 'num' : '' }, content);
        }));
        tableRows.set(x.n, tr);
        return tr;
      }));
      panelBody.replaceChildren(
        h('p', { class: 'muted small table-note', text: `${plural(shots.length, 'shot')}${nMeasured() < shots.length ? `, ${nMeasured()} measured` : ''}. Click a row to watch it, or a column name to sort. Green is on target, orange needs work.` }),
        h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'All shots' }, h('table', { class: 'shots' }, thead, tbody)),
        pages > 1 ? h('div', { class: 'pager' },
          h('button', { type: 'button', class: 'btn small', disabled: tpage === 0, onclick: () => { tpage--; renderTable(); panelBody.scrollTop = 0; } }, 'Previous 50'),
          h('span', { class: 'muted small', text: `Shots ${tpage * PAGE + 1}–${Math.min(shots.length, tpage * PAGE + PAGE)} of ${shots.length}` }),
          h('button', { type: 'button', class: 'btn small', disabled: tpage >= pages - 1, onclick: () => { tpage++; renderTable(); panelBody.scrollTop = 0; } }, 'Next 50'),
          shots[cur] && !rows.slice(tpage * PAGE, tpage * PAGE + PAGE).includes(shots[cur]) ? h('button', { type: 'button', class: 'btn small', onclick: () => { tpage = Math.floor(rows.indexOf(shots[cur]) / PAGE); renderTable(); } }, 'Go to the shot on screen') : null) : null);
    }

    /* ---------- header + layout ---------- */
    const sub = h('p', { class: 'sbar-meta' });
    function subtitle() { sub.textContent = [fmtLength(R.duration_s), plural(shots.length, 'shot') + (nMeasured() < shots.length ? `, ${nMeasured()} measured` : ''), R.settings?.view === 'side' ? 'filmed from the side' : 'filmed from behind'].filter(Boolean).join(' · '); }
    subtitle();
    const left = h('section', { class: 'left', 'aria-label': 'Video' },
      h('div', { class: 'sbar' },
        h('a', { class: 'back', href: '#/' }, icon('back', 18), 'All videos'),
        h('div', { class: 'sbar-t' }, h('h1', { text: name.replace(/\.[^.]+$/, ''), title: name }), sub), skelBtn),
      stage, transport, tl,
      h('p', { class: 'keys' }, h('kbd', { text: 'Space' }), ' play · ', h('kbd', { text: '←' }), h('kbd', { text: '→' }), ' shots · ', h('kbd', { text: ',' }), h('kbd', { text: '.' }), ' frame by frame · ', h('kbd', { text: 'S' }), ' slow replay'));
    const panel = h('aside', { class: 'panel', 'aria-label': 'Coaching' }, tablist, panelBody);
    main.classList.toggle('portrait', (R.video_h || 0) > (R.video_w || 0));
    main.replaceChildren(left, panel);

    buildMarkers();
    setZoom(clamp(dur / 360, 1, maxZoom()));
    setTab(tab);
    syncPlayBtn(); updateTime(); sizeCanvas();

    /* ---------- keyboard ---------- */
    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t.matches?.('input,textarea,select,[contenteditable]')) return;
      const kb = t !== document.body && t.matches?.(':focus-visible');
      const k = e.key;
      if (k === ' ') { if (kb && t.matches('button,a,summary')) return; e.preventDefault(); togglePlay(); }
      else if (k === 'ArrowLeft') { if (kb && t.closest('.table-wrap,.panel-body')?.matches('.table-wrap')) return; e.preventDefault(); prevShot(); }
      else if (k === 'ArrowRight') { if (kb && t.closest('.table-wrap,.panel-body')?.matches('.table-wrap')) return; e.preventDefault(); nextShot(); }
      else if (k === ',') { e.preventDefault(); step(-1); }
      else if (k === '.') { e.preventDefault(); step(1); }
      else if (k === 's' || k === 'S') { e.preventDefault(); slowReplay(); }
      else if (k === 'Escape' && queue) endQueue(true);
    }
    document.addEventListener('keydown', onKey);
    cleanups.push(() => document.removeEventListener('keydown', onKey));

    /* ---------- frame loop ---------- */
    function frame() {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const ct = video.currentTime;
      if (queue) {
        if (!queue.armed && ct < queue.to - 0.05 && !video.seeking) queue.armed = true;
        if (queue.armed && ct >= queue.to) { nextInQueue(); return; }
      }
      if (ct === lastT && !dirty) return;
      lastT = ct; dirty = false;
      const drawT = mediaT !== null && Math.abs(mediaT - ct) < 0.12 && !video.seeking ? mediaT : ct;
      drawOverlay(drawT);
      updatePlayhead(ct);
      updateTime();
      updateCurrent(ct);
      if (courtRefs) courtRefs.update(ct);
    }
    raf = requestAnimationFrame(frame);
    cleanups.push(() => { cancelAnimationFrame(raf); video.pause(); video.removeAttribute('src'); video.load(); });
  }

  return () => { alive = false; cleanups.forEach((f) => { try { f(); } catch { /* already gone */ } }); };
}

/* ------------------------------------------------------------------ progress */

function progressView(root) {
  let alive = true;
  const page = h('main', { class: 'page' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', { text: 'Your progress' }), h('p', { class: 'page-sub', text: 'How your basics change from one video to the next.' }))),
    stateBox({ spinner: true, text: 'Loading your sessions…' }));
  root.append(page);
  const setBody = (...kids) => { while (page.children.length > 1) page.lastChild.remove(); page.append(...kids); };

  (async () => {
    let sessions, dates = {};
    try {
      const [p, v] = await Promise.all([api('/api/progress'), api('/api/videos').catch(() => ({ videos: [] }))]);
      sessions = p.sessions || [];
      for (const x of v.videos || []) dates[x.name] = x.date;
    } catch (e) {
      if (!alive) return;
      setBody(stateBox({ ico: 'alert', cls: 'error', title: 'Couldn’t load your progress', text: 'Check that the Padel Coach window is still open, then try again.', actions: h('button', { type: 'button', class: 'btn primary', onclick: route }, 'Try again') }));
      return;
    }
    if (!alive) return;
    sessions = sessions.filter((x) => x.shots > 0 && ['knee_bend_deg', 'split_step_pct', 'turned_early_s', 'ready_hand_height'].some((k) => isNum(x[k]))).map((x) => ({ ...x, when: dates[x.video] || x.date })).sort((a, b) => (a.when || '').localeCompare(b.when || '') || a.video.localeCompare(b.video));
    if (!sessions.length) {
      setBody(h('div', { class: 'empty' },
        h('div', { class: 'empty-art', 'aria-hidden': 'true' }, icon('chart', 34, 1.4)),
        h('h2', { text: 'Nothing to compare yet' }),
        h('p', { text: 'Analyse a video first. After the second one, this page shows whether your knees, your hop, your turn and your ready position are getting better.' }),
        h('a', { class: 'btn primary', href: '#/' }, 'Go to your videos')));
      return;
    }
    const keys = ['ready_hand_height', 'split_step_pct', 'turned_early_s', 'knee_bend_deg', 'middle_pct'];
    const one = sessions.length < 2;
    const kids = [];
    if (one) {
      kids.push(h('div', { class: 'callout' }, icon('chart', 18), h('div', {},
        h('strong', { text: 'One video so far' }),
        h('p', { text: 'These are your starting numbers. Analyse a second video, filmed from the same spot, and lines will appear here showing what changed.' }))));
    }
    kids.push(h('div', { class: 'pgrid' }, keys.map((key) => progressCard(key, sessions))));
    kids.push(h('section', { class: 'sec' },
      h('h2', { class: 'sec-h', text: 'Sessions' }),
      h('div', { class: 'table-wrap' }, h('table', { class: 'shots plain' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Video' }), h('th', { scope: 'col', text: 'Date' }), h('th', { scope: 'col', class: 'num', text: 'Shots' }), keys.map((k) => h('th', { scope: 'col', class: 'num', text: METRICS[k].short })))),
        h('tbody', {}, [...sessions].reverse().map((x) => h('tr', {},
          h('td', {}, h('a', { href: `#/v/${enc(x.video)}`, text: x.video.replace(/\.[^.]+$/, '') })),
          h('td', { text: fmtDate(x.when) }), h('td', { class: 'num', text: String(x.shots ?? '–') }),
          keys.map((k) => h('td', { class: 'num' }, h('span', { class: `val ${rate(k, x[k])}`, text: fmtMetric(k, x[k]) }))))))))));
    kids.push(h('p', { class: 'limits', text: 'Only compare videos filmed from the same spot. The targets are starting points for a beginner: your own trend matters more than any single number.' }));
    setBody(...kids);
  })();

  function progressCard(key, sessions) {
    const m = METRICS[key];
    const pts = sessions.map((x, i) => ({ i, v: x[key], x })).filter((p) => isNum(p.v));
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    const st = last ? rate(key, last.v) : 'na';
    let trend = null;
    if (last && prev) {
      const d = last.v - prev.v;
      const better = m.lowerIsBetter ? d < 0 : d > 0;
      const flat = Math.abs(d) < (m.max - m.min) * 0.01;
      trend = h('span', { class: `trend ${flat ? '' : better ? 'good' : 'bad'}`, text: flat ? 'Same as last time' : `${d > 0 ? 'Up' : 'Down'} ${fmtNum(Math.abs(d), m.digits)}${m.unit} since last time${better ? ': better' : ''}` });
    }
    return h('article', { class: `pcard ${st}` },
      h('div', { class: 'stat-top' }, h('h2', { text: m.label }), last ? rateChip(st) : null),
      h('div', { class: 'stat-v' }, h('strong', { text: last ? fmtMetric(key, last.v) : '–' }), h('span', { text: last ? `latest · aim for ${m.target}` : key === 'middle_pct' ? 'Mark the court corners in a video to see this' : 'Not measured yet' })),
      trend,
      pts.length ? lineChart(key, sessions, pts) : null,
      h('p', { class: 'stat-x', text: m.explain }));
  }
  function lineChart(key, sessions, pts) {
    const m = METRICS[key];
    const W = 320, H = 120, pl = 10, pr = 10, pt = 12, pb = 22;
    const lo = Math.min(m.min, ...pts.map((p) => p.v)), hi = Math.max(m.max, ...pts.map((p) => p.v));
    const n = sessions.length;
    const X = (i) => (n === 1 ? W / 2 : pl + (i / (n - 1)) * (W - pl - pr));
    const Y = (v) => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'line', role: 'img', 'aria-label': `${m.label} over ${plural(n, 'session')}: ${pts.map((p) => fmtMetric(key, p.v)).join(', ')}` },
      s('rect', { x: 0, y: Y(Math.min(hi, m.hi)), width: W, height: Math.max(0, Y(Math.max(lo, m.lo)) - Y(Math.min(hi, m.hi))), rx: 4, class: 'strip-band' }),
      s('line', { x1: 0, x2: W, y1: H - pb, y2: H - pb, class: 'strip-axis' }),
      pts.length > 1 ? s('polyline', { class: 'line-p', points: pts.map((p) => `${X(p.i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ') }) : null,
      pts.map((p) => s('circle', { cx: X(p.i).toFixed(1), cy: Y(p.v).toFixed(1), r: p === pts[pts.length - 1] ? 5 : 3.5, class: `line-d ${rate(key, p.v)}` }, s('title', { text: `${p.x.video} · ${fmtDate(p.x.when)} · ${fmtMetric(key, p.v)}` }))),
      s('text', { x: n === 1 ? W / 2 : pl, y: H - 6, class: 'strip-t', 'text-anchor': n === 1 ? 'middle' : 'start', text: fmtDate(sessions[0].when) }),
      n > 1 ? s('text', { x: W - pr, y: H - 6, class: 'strip-t', 'text-anchor': 'end', text: fmtDate(sessions[n - 1].when) }) : null);
    return svg;
  }
  return () => { alive = false; };
}

route();
