const API = 'https://script.google.com/macros/s/AKfycbxfhcwu8X6o-0g669k5aOei0zftHnblIWVoXtACWnptkCrxoGh18M3rUKKCLsBbu-AU-Q/exec';
const CHUNK = 16 * 1024 * 1024;
const $ = (id) => document.getElementById(id);
const N = {};
const S = { sel: null, admin: false, q: '', rows: [], shown: null, tok: null, tokAt: 0, v: 1, multi: new Set(), anchor: null, found: null, searching: false, drag: null, sorts: {}, share: null, spw: '', rootName: 'files', view: null, exp: null };
try { S.sorts = JSON.parse(localStorage.getItem('dump_sort') || '{}') || {}; } catch (e) { S.sorts = {}; }
let ROOT = null;
// The admin password and the snapshot key live only in this tab's sessionStorage:
// other tabs and other pages on the site cannot read them, and they are gone
// when the tab closes. Copies older versions kept in localStorage are erased.
try { localStorage.removeItem('dump_pw'); localStorage.removeItem('dump_rt'); } catch (e) {}
const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch (e) { return k in MEM ? MEM[k] : null; } },
  set(k, v) { try { sessionStorage.setItem(k, String(v)); } catch (e) { MEM[k] = String(v); } },
  del(k) { delete MEM[k]; try { sessionStorage.removeItem(k); } catch (e) {} }
};
const pw = () => (new URLSearchParams(location.search).has('as') ? '' : ss.get('dump_pw') || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIEWI = {
  tree: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h4M4 5v14M4 12h5M4 19h5M12 5h8M13 12h7M13 19h7"/></svg>',
  dir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>'
};
const BIG = {
  dir: '<svg viewBox="0 0 64 52" aria-hidden="true"><path class="fb" d="M3 8a4 4 0 0 1 4-4h15l5 5h30a4 4 0 0 1 4 4v31a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><rect class="fp" x="8" y="10" width="48" height="22" rx="2"/><path class="ff" d="M3 18a4 4 0 0 1 4-4h50a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/></svg>',
  up: '<svg viewBox="0 0 64 52" aria-hidden="true"><path class="fb" d="M3 8a4 4 0 0 1 4-4h15l5 5h30a4 4 0 0 1 4 4v31a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><rect class="fp" x="8" y="10" width="48" height="22" rx="2"/><path class="ff" d="M3 18a4 4 0 0 1 4-4h50a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><path class="fa" d="M32 40V24M25 30l7-7 7 7" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  file: '<svg viewBox="0 0 48 60" aria-hidden="true"><path class="pg" d="M7 2h24l14 14v38a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z"/><path class="pc" d="M31 2v10a4 4 0 0 0 4 4h10"/></svg>'
};
const ICON = {
  dir: '<svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>',
  file: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};

const SBU = 'https://vadbagtnekrjwrimvgxe.supabase.co/rest/v1/';
const SBK = 'sb_publishable_cir6pa7E0qNeYSfQduIYJA_-x1qnRxp';
const MUT = new Set(['trash', 'vis', 'move', 'mkdir', 'fetch', 'rename', 'publicize', 'drive', 'undrive', 'audit']);
const DK = 'files_dirty';
const MEM = {};
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return k in MEM ? MEM[k] : null; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { MEM[k] = String(v); } },
  del(k) { delete MEM[k]; try { localStorage.removeItem(k); } catch (e) {} }
};
const SNAPS = { adm: null, admAt: 0, admKey: '' };

function index(d, t) {
  if (!d || !d.root || !Array.isArray(d.items)) return null;
  const map = {};
  const kids = {};
  d.items.forEach((it) => { map[it.id] = it; (kids[it.p] || (kids[it.p] = [])).push(it); });
  return { root: d.root, v: d.v || 4, t: Number(t) || 0, map, kids };
}

function admSnap(rt) {
  if (SNAPS.adm && (SNAPS.admKey !== rt || Date.now() - SNAPS.admAt > 60000)) SNAPS.adm = null;
  if (!SNAPS.adm) {
    SNAPS.admAt = Date.now();
    SNAPS.admKey = rt;
    SNAPS.adm = fetch(SBU + 'rpc/get_files_admin', { method: 'POST', headers: { apikey: SBK, 'Content-Type': 'application/json' }, body: JSON.stringify({ rt }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? index(j.data, j.t) : null))
      .catch(() => null);
  }
  return SNAPS.adm;
}

async function sha(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function readKey() {
  const p = pw();
  if (!p) return null;
  let o = null;
  try { o = JSON.parse(ss.get('dump_rt') || 'null'); } catch (e) {}
  if (!o || !o.rt || !o.h) return null;
  try { return o.h === (await sha('files:' + p)) ? o.rt : null; } catch (e) { return null; }
}

async function saveKey(rt) {
  const p = pw();
  if (!p || !rt) return;
  try { ss.set('dump_rt', JSON.stringify({ h: await sha('files:' + p), rt })); } catch (e) {}
}

function dropKey() {
  ss.del('dump_rt');
  SNAPS.adm = null;
}

function markDirty() {
  ls.set(DK, Math.max(Date.now(), Number(ls.get(DK) || 0) + 1));
}

const dirty = () => !!ls.get(DK);

function plain(it) {
  const o = Object.assign({}, it);
  delete o.p;
  return o;
}

function buildList(s, id, admin) {
  const path = [];
  let cur = id;
  for (let i = 0; i < 60 && cur !== s.root; i++) {
    const it = s.map[cur];
    if (!it) return null;
    path.unshift(it);
    cur = it.p;
  }
  if (cur !== s.root) return null;
  const crumbs = [{ id: s.root, name: 'files' }].concat(path.map((it) => ({ id: it.id, name: it.name })));
  const r = { crumbs, admin, v: s.v };
  const self = path[path.length - 1];
  if (self && !self.folder) { r.file = plain(self); return r; }
  if (admin) r.drive = !!(self && self.drive);
  r.items = (s.kids[id] || []).map(plain);
  return r;
}

async function adminSnap() {
  if (!pw() || dirty()) return null;
  const rt = await readKey();
  if (!rt) return null;
  const s = await admSnap(rt);
  return s && !dirty() ? s : null;
}

async function fromSnap(o) {
  if (S.share || o.s) return null;
  if (!pw()) return null;
  const admin = true;
  const s = await adminSnap();
  if (!s) return null;
  const r = buildList(s, o.id || s.root, admin);
  if (r && admin) S.snapT = Math.max(S.snapT || 0, s.t);
  return r;
}

async function dirsFromSnap() {
  const s = await adminSnap();
  if (!s) return null;
  const dirs = [];
  (function rec(pid, path) {
    (s.kids[pid] || []).filter((it) => it.folder).sort((a, b) => a.name.localeCompare(b.name)).forEach((it) => {
      const p = path + it.name + '/';
      dirs.push({ id: it.id, path: p, parent: pid });
      rec(it.id, p);
    });
  })(s.root, '');
  return { dirs };
}

function snapBody() {
  return JSON.stringify({ a: 'snap', pw: pw() });
}

function queueSnap(delay) {
  if (!pw()) return;
  S.snapDue = true;
  clearTimeout(queueSnap.t);
  queueSnap.t = setTimeout(fireSnap, delay == null ? 2500 : delay);
}

async function fireSnap() {
  S.snapDue = false;
  const at = Date.now();
  let j = null;
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: snapBody(), keepalive: true });
    j = await r.json();
  } catch (e) {}
  if (j && j.ok) { onSnapOk(at); return; }
  if (j && j.error === 'Wrong password') { lockOut(); return; }
  S.snapFails = (S.snapFails || 0) + 1;
  if (S.snapFails <= 2) setTimeout(() => { if (!S.snapDue) queueSnap(0); }, 10000);
}

function onSnapOk(at) {
  S.snapFails = 0;
  const m = Number(ls.get(DK) || 0);
  if (m && m < at) ls.del(DK);
  SNAPS.adm = null;
  resync();
}

function lockOut() {
  if (!pw()) return;
  ss.del('dump_pw');
  dropKey();
  S.tok = null;
  if (pending()) return;
  init().then(() => toast('Signed out because the password changed'));
}

function reachable(id) {
  let n = N[id];
  for (let i = 0; i < 80; i++) {
    if (!n) return false;
    if (n.id === ROOT) return true;
    const p = N[n.parent];
    if (!p || !p.kids || !p.kids.includes(n.id)) return false;
    n = p;
  }
  return false;
}

async function resync() {
  const calm = () => S.admin && pw() && !S.share && !dirty() && !S.inflight && !S.drag && !pending() && !document.querySelector('dialog[open]');
  if (!calm()) return;
  const s = await adminSnap();
  if (!s || !calm() || s.root !== ROOT || (S.snapT && s.t <= S.snapT)) return;
  S.snapT = s.t;
  Object.keys(N).forEach((id) => {
    const n = N[id];
    if (!n.folder || !n.kids || (id !== ROOT && !s.map[id])) return;
    const r = buildList(s, id, true);
    if (r && !r.file) ingest(r);
  });
  if (S.sel && !reachable(S.sel)) {
    let x = N[S.sel] ? N[S.sel].parent : null;
    while (x && !reachable(x)) x = N[x] ? N[x].parent : null;
    S.sel = x || ROOT;
  }
  Array.from(S.multi).forEach((id) => { if (!reachable(id)) S.multi.delete(id); });
  S.shown = null;
  render();
}

window.addEventListener('pagehide', () => {
  if (!S.snapDue) return;
  S.snapDue = false;
  clearTimeout(queueSnap.t);
  try { navigator.sendBeacon(API, new Blob([snapBody()], { type: 'text/plain;charset=utf-8' })); } catch (e) {}
});

async function api(a, o) {
  o = o || {};
  if (a === 'list' && S.base && !o.s) return blist(o.id);
  if (a === 'list') {
    const hit = await fromSnap(o);
    if (hit) return hit;
  }
  if (a === 'dirs') {
    const hit = await dirsFromSnap();
    if (hit) return hit;
  }
  const m = MUT.has(a);
  if (m) { markDirty(); S.inflight = (S.inflight || 0) + 1; }
  try {
    const j = await call(a, o);
    if (a === 'list' && !o.s && !S.share) {
      if (j.admin && j.rt) await saveKey(j.rt);
      else if (!j.admin) dropKey();
    }
    return j;
  } finally {
    if (m) { S.inflight--; markDirty(); queueSnap(); }
  }
}

const TH = new Set();
async function thumbs(dirId) {
  const d = N[dirId];
  if (!S.admin || !d || !d.kids || TH.has(dirId)) return;
  if (!d.kids.some((k) => N[k] && isImg(N[k]) && !N[k].thumb)) return;
  TH.add(dirId);
  try {
    const t = await token();
    let page = '';
    do {
      const q = encodeURIComponent("'" + dirId + "' in parents and trashed = false");
      const r = await fetch('https://www.googleapis.com/drive/v3/files?q=' + q + '&fields=nextPageToken,files(id,thumbnailLink)&pageSize=1000' + (page ? '&pageToken=' + encodeURIComponent(page) : ''), { headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) return;
      const j = await r.json();
      (j.files || []).forEach((f) => { if (f.thumbnailLink && N[f.id]) N[f.id].thumb = f.thumbnailLink; });
      page = j.nextPageToken || '';
    } while (page);
    S.shown = null;
    render();
  } catch (e) {}
}

async function call(a, o) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ a, pw: pw() }, S.share ? { s: S.share, spw: S.spw } : {}, o || {}))
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j;
}

function toast(t, stick) {
  $('toast').textContent = t;
  $('toast').classList.add('on');
  clearTimeout(toast.t);
  if (!stick) toast.t = setTimeout(() => $('toast').classList.remove('on'), 2600);
}

function untoast() {
  clearTimeout(toast.t);
  $('toast').classList.remove('on');
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function ask(title, o) {
  o = o || {};
  return new Promise((res) => {
    const d = $('dlg');
    $('dt').textContent = title;
    $('dm').textContent = o.msg || '';
    $('dm').hidden = !o.msg;
    $('di').hidden = o.input === false;
    $('di').type = o.type || 'text';
    $('di').value = o.value || '';
    $('dok').textContent = o.ok || 'OK';
    d.returnValue = '';
    d.onclose = () => res(d.returnValue === 'ok' ? (o.input === false ? true : $('di').value.trim()) : null);
    d.showModal();
    if (o.input !== false) { $('di').focus(); $('di').select(); }
  });
}
$('dno').onclick = () => $('dlg').close('no');

function size(n) {
  if (!n) return '';
  const u = ['B', 'K', 'M', 'G', 'T'];
  let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + u[i];
}

const linkOf = (id) => location.origin + location.pathname + (guest() ? '#' + V.token + (id && id !== ROOT && ROOT !== '~' ? '/' + id : '') : id && id !== ROOT ? '#' + id : '');
const dlOf = (id) => 'https://drive.google.com/uc?export=download&id=' + id;

function pathOf(id) {
  const p = [];
  let n = N[id];
  while (n && n.id !== ROOT) { p.unshift(n.name); n = N[n.parent]; }
  return p;
}

function ingest(r) {
  S.admin = !!r.admin;
  S.v = r.v || 1;
  const c = r.crumbs;
  if (!ROOT) { ROOT = c[0].id; S.rootName = S.share || S.base ? c[0].name || 'shared' : 'files'; }
  c.forEach((x, i) => {
    if (r.file && i === c.length - 1) return;
    if (!N[x.id]) N[x.id] = { id: x.id, name: x.name, folder: true, vis: i ? 'private' : 'public', parent: i ? c[i - 1].id : null, kids: null, open: !i };
  });
  if (r.file) return;
  const self = c[c.length - 1].id;
  if (S.admin) N[self].drive = !!r.drive;
  N[self].kids = r.items.map((it) => {
    const o = N[it.id] || (N[it.id] = { kids: null, open: false });
    Object.assign(o, it, { parent: self });
    return it.id;
  });
  sortKids(self);
}

async function loadDir(id) {
  ingest(await api('list', id ? { id } : {}));
}

function walk(onlyOpen) {
  const out = [];
  (function rec(id, depth, path) {
    const n = N[id];
    if (!n || !n.kids) return;
    n.kids.forEach((k) => {
      const c = N[k];
      const p = path + c.name + (c.folder ? '/' : '');
      out.push({ n: c, depth, path: p, dir: path });
      if (c.folder && (!onlyOpen || c.open)) rec(k, depth + 1, p);
    });
  })(ROOT, 0, '');
  return out;
}

function onRow(e, id) {
  if (S.view) { S.view = null; S.shown = null; }
  if (S.admin && (e.ctrlKey || e.metaKey)) {
    if (!S.multi.size && S.sel && S.sel !== ROOT && S.sel !== id && N[S.sel]) S.multi.add(S.sel);
    if (S.multi.has(id)) S.multi.delete(id); else S.multi.add(id);
    S.anchor = id;
    render();
    return;
  }
  if (S.admin && e.shiftKey) {
    const a = S.rows.indexOf(S.anchor || S.sel);
    const b = S.rows.indexOf(id);
    if (a >= 0 && b >= 0) {
      S.multi = new Set(S.rows.slice(Math.min(a, b), Math.max(a, b) + 1));
      render();
      return;
    }
  }
  S.multi.clear();
  S.anchor = id;
  pick(id, true);
}

const TREE = { ids: null, open: new Set(), y: null, h: 0 };
const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

const EXTC = [['pdf', /^pdf$/], ['img', /^(jpe?g|png|gif|webp|avif|bmp|svg|heic)$/], ['vid', /^(mp4|mov|mkv|webm|avi|m4v)$/], ['aud', /^(mp3|wav|m4a|flac|ogg|aac)$/], ['zip', /^(zip|rar|7z|tar|gz|tgz|xz)$/], ['doc', /^(docx?|odt|rtf|pages)$/], ['sht', /^(xlsx?|csv|ods|numbers)$/], ['ppt', /^(pptx?|odp|key)$/], ['code', /^(c|h|cpp|hpp|cc|py|js|ts|java|go|rs|v|sv|vhd|html|css|json|md|tex|sh|ipynb|m|r|sql|ya?ml)$/]];

function bigIcon(n) {
  const b = el('span', 'tib');
  if (n.folder) { b.innerHTML = BIG.dir; return b; }
  if (isImg(n)) {
    b.classList.add('pic');
    b.append(imgEl(n, 220, (im) => { b.classList.remove('pic'); im.remove(); fileGlyph(b, n); }));
    return b;
  }
  fileGlyph(b, n);
  return b;
}

function fileGlyph(b, n) {
  b.insertAdjacentHTML('beforeend', BIG.file);
  const m = (n.name || '').match(/\.([a-z0-9]{1,5})$/i);
  const x = m ? m[1].toLowerCase() : '';
  const c = (EXTC.find(([, re]) => re.test(x)) || ['txt'])[0];
  if (/^application\/vnd\.google-apps\./.test(n.mime || '')) b.append(el('span', 'tix c-doc', 'G'));
  else if (x) b.append(el('span', 'tix c-' + c, x.slice(0, 4).toUpperCase()));
}

function renderDir() {
  const T = $('tree');
  T.textContent = '';
  T.dataset.flat = '1';
  TREE.ids = null;
  TREE.y = null;
  const sel = N[S.sel] || N[ROOT];
  const dir = sel.folder ? sel.id : sel.parent || ROOT;
  const D = N[dir];
  const P = el('div', 'dpath');
  const chain = [];
  for (let x = dir; x && N[x]; x = x === ROOT ? null : N[x].parent) chain.unshift(x);
  chain.forEach((x, i) => {
    const last = i === chain.length - 1;
    const a = el(last ? 'b' : 'a', '', x === ROOT ? S.rootName : N[x].name);
    if (!last) a.onclick = () => pick(x, false);
    P.append(a, el('i', '', '/'));
  });
  T.append(P);
  const t = S.q.toLowerCase().split(/\s+/).filter(Boolean);
  const all = D.kids || [];
  const ids = all.filter((k) => N[k] && t.every((x) => N[k].name.toLowerCase().includes(x)));
  S.rows = ids;
  $('count').textContent = D.kids ? ids.length + '/' + all.length : '';
  const G = el('div', 'tig');
  if (dir !== ROOT && D.parent) {
    const up = el('button', 'ti uprow');
    up.type = 'button';
    up.dataset.id = D.parent;
    up.title = 'Up to ' + (D.parent === ROOT ? S.rootName : N[D.parent].name);
    const ib = el('span', 'tib');
    ib.innerHTML = BIG.up;
    up.append(ib, el('span', 'tin', '..'));
    up.onclick = () => pick(D.parent, false);
    G.append(up);
  }
  ids.forEach((k) => {
    const n = N[k];
    const b = el('button', 'ti' + (n.folder ? ' dir' : '') + (k === S.sel ? ' sel' : ''));
    b.type = 'button';
    b.dataset.id = k;
    b.title = n.name;
    b.append(bigIcon(n), el('span', 'tin', n.name));
    b.onclick = () => pick(k, false);
    G.append(b);
  });
  T.append(G);
  if (!D.kids) T.append(el('div', 'note', ''));
  else if (!all.length) T.append(el('div', 'note', 'Empty folder.'));
  else if (!ids.length) T.append(el('div', 'note', 'No match in this folder'));
  const s2 = T.querySelector('.ti.sel');
  if (s2) s2.scrollIntoView({ block: 'nearest' });
}

function renderTree() {
  if (guest() && lmode() === 'dir') { renderDir(); return; }
  const T = $('tree');
  const all = walk(false);
  let rows;
  if (S.found) {
    rows = S.found.filter((id) => N[id]).map((id) => ({ n: N[id], depth: 0, path: (N[id].spath || '') + N[id].name, dir: N[id].spath || '' }));
  } else if (S.q) {
    const t = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    rows = all.filter((r) => t.every((x) => r.path.toLowerCase().includes(x)));
  } else {
    rows = walk(true);
  }
  const flat = !!(S.q || S.found);
  S.rows = rows.map((r) => r.n.id);
  $('count').textContent = S.found ? rows.length + ' found' : rows.length + '/' + all.length;
  const ids = new Set(S.rows);
  const prev = !flat && T.dataset.flat === '0' ? TREE.ids : null;
  const was = TREE.open;
  TREE.ids = ids;
  TREE.open = new Set(rows.filter((r) => r.n.folder && r.n.open).map((r) => r.n.id));
  T.dataset.flat = flat ? '1' : '0';
  const flips = [];
  const tops = {};
  if (prev && motion()) T.querySelectorAll('.row').forEach((r) => { tops[r.dataset.id] = r.offsetTop; });
  let fresh = 0;
  T.textContent = '';
  const ind = el('div', 'ind');
  T.append(ind);
  if (!rows.length && !S.searching) {
    T.append(el('div', 'note', S.found ? 'No results in any folder' : S.q ? 'No match in open folders' : S.admin ? 'Empty. Drop files here to upload.' : 'Nothing here yet.'));
  }
  const top = guest() && !flat && ROOT !== '~' && N[ROOT];
  if (top) {
    const rr = el('div', 'row dir open groot' + (S.sel === ROOT && !S.multi.size ? ' sel' : ''));
    rr.dataset.id = ROOT;
    rr.append(el('span', 'caret', '\u25b8'));
    rr.insertAdjacentHTML('beforeend', ICON.dir);
    rr.append(el('span', 'nm', S.rootName));
    rr.onclick = () => pick(ROOT, false);
    T.append(rr);
  }
  rows.forEach((r) => {
    const n = r.n;
    const open = n.open && !flat;
    const before = prev && n.folder && prev.has(n.id) ? was.has(n.id) : open;
    const row = el('div', 'row' + (n.folder ? ' dir' : '') + (before ? ' open' : '') + (n.id === S.sel && !S.multi.size ? ' sel' : '') + (S.multi.has(n.id) ? ' msel' : ''));
    if (before !== open) flips.push(row);
    if (prev && !prev.has(n.id) && motion()) { row.classList.add('in'); row.style.setProperty('--d', Math.min(fresh++, 12) * 16 + 'ms'); }
    row.dataset.id = n.id;
    if (!flat) row.style.paddingLeft = 11 + (r.depth + (top ? 1 : 0)) * 18 + 'px';
    row.append(el('span', 'caret', n.folder && !flat ? '▸' : ''));
    row.insertAdjacentHTML('beforeend', n.folder ? ICON.dir : ICON.file);
    const nm = el('span', 'nm');
    if (flat) { nm.append(el('i', '', r.dir)); nm.append(n.name + (n.folder ? '/' : '')); }
    else nm.textContent = n.name;
    nm.title = r.path;
    row.append(nm);
    if (S.admin && n.vis === 'public') { const d = el('span', 'dot'); d.title = 'Public'; row.append(d); }
    row.onclick = (e) => onRow(e, n.id);
    if (S.admin) {
      row.draggable = true;
      row.ondragstart = (e) => {
        S.drag = S.multi.has(n.id) ? Array.from(S.multi) : [n.id];
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', S.drag.length > 1 ? S.drag.length + ' items' : n.name);
      };
      row.ondragend = () => { S.drag = null; cool(); };
    }
    T.append(row);
  });
  if (S.searching) T.append(el('div', 'hint', 'Searching every folder'));
  else if (S.q && !S.found && !S.base && lmode() === 'tree') T.append(el('div', 'hint', S.share ? 'Press Enter to search inside this link' : 'Press Enter to search every folder, including inside files'));
  const s = T.querySelector('.sel');
  if (flips.length) { void T.offsetHeight; flips.forEach((r) => r.classList.toggle('open')); }
  T.querySelectorAll('.row').forEach((r) => {
    const t = tops[r.dataset.id];
    if (t != null && t !== r.offsetTop) r.animate([{ transform: 'translateY(' + (t - r.offsetTop) + 'px)' }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.7,.3,1)' });
  });
  if (s) {
    const y = s.offsetTop;
    const h = s.offsetHeight;
    if (TREE.y != null && motion()) {
      ind.style.transform = 'translateY(' + TREE.y + 'px)';
      ind.style.height = TREE.h + 'px';
      void ind.offsetHeight;
    }
    ind.style.transform = 'translateY(' + y + 'px)';
    ind.style.height = h + 'px';
    TREE.y = y;
    TREE.h = h;
    s.scrollIntoView({ block: 'nearest' });
  } else {
    ind.hidden = true;
    TREE.y = null;
  }
}

function btn(t, fn, cls) {
  const b = el('button', cls || '', t);
  b.onclick = fn;
  return b;
}

const SORTS = [['name', 'Name'], ['new', 'Newest'], ['old', 'Oldest'], ['big', 'Largest'], ['small', 'Smallest']];

let MEAS = null;
function fit(s) {
  if (!MEAS) { MEAS = document.createElement('canvas').getContext('2d'); MEAS.font = '13px ' + getComputedStyle(document.documentElement).getPropertyValue('--sans'); }
  const o = s.options[s.selectedIndex];
  s.style.width = Math.ceil(MEAS.measureText(o ? o.text : '').width) + 16 + 'px';
}

function sortSelect(id) {
  const s = el('select', 'sort');
  const w = el('label', 'tsel', 'Sort');
  w.title = 'Sort this folder';
  w.append(s);
  SORTS.forEach((o) => { const x = el('option', '', o[1]); x.value = o[0]; s.append(x); });
  s.value = S.sorts[id] || 'name';
  fit(s);
  s.onchange = () => {
    if (s.value === 'name') delete S.sorts[id]; else S.sorts[id] = s.value;
    try { localStorage.setItem('dump_sort', JSON.stringify(S.sorts)); } catch (e) {}
    sortKids(id);
    render();
  };
  return w;
}

function fmtDate(d) {
  return d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

function listing(ids, mode) {
  const L = el('div', 'ls');
  ids.forEach((k, i) => {
    const c = N[k];
    L.append(el('span', 't', i === ids.length - 1 ? '└── ' : '├── '));
    const a = el('a', c.folder ? 'd' : '', c.name + (c.folder ? '/' : ''));
    a.onclick = () => { S.multi.clear(); pick(c.id, false); };
    L.append(a);
    let m = '';
    if (!c.folder && (mode === 'big' || mode === 'small')) m = size(c.size) || '0B';
    if (mode === 'new' || mode === 'old') m = fmtDate(c.modified);
    if (m) L.append(el('span', 'm', '   ' + m));
    L.append('\n');
  });
  return L;
}

function renderMulti() {
  const ids = Array.from(S.multi).filter((id) => N[id]);
  const P = $('ppath');
  P.textContent = '';
  P.append(el('strong', '', ids.length + ' selected'));
  P.title = '';
  const dirs = ids.filter((id) => N[id].folder).length;
  const files = ids.length - dirs;
  const bytes = ids.reduce((a, id) => a + (N[id].folder ? 0 : N[id].size || 0), 0);
  const bits = [];
  if (files) bits.push(files + (files === 1 ? ' file' : ' files'));
  if (dirs) bits.push(dirs + (dirs === 1 ? ' folder' : ' folders'));
  if (bytes) bits.push(size(bytes));
  $('pmeta').textContent = '';
  $('pmeta').append(mb(bits));
  const A = $('acts');
  A.textContent = '';
  A.append(btn('Move', () => moveVia(ids)));
  A.append(btn('Make public', () => visItems(ids, 'public')));
  A.append(btn('Make private', () => visItems(ids, 'private')));
  A.append(btn('Delete', () => trashItems(ids), 'bad'));
  A.append(btn('Clear', () => { S.multi.clear(); render(); }));
  const B = $('pbody');
  const key = 'multi:' + ids.join(',');
  if (S.shown === key) return;
  S.shown = key;
  B.textContent = '';
  B.append(listing(ids, 'name'));
}

function mb(a) {
  const s = el('span', 'mb');
  a.forEach((t) => s.append(typeof t === 'string' ? el('span', '', t) : t));
  return s;
}

function renderPreview() {
  if (S.view === 'exposed') { renderExposed(); return; }
  if (S.multi.size) { renderMulti(); return; }
  const n = N[S.sel] || N[ROOT];
  if (!n) return;
  const p = pathOf(n.id);
  const P = $('ppath');
  P.textContent = '';
  P.append(S.rootName + '/' + p.slice(0, -1).map((x) => x + '/').join(''));
  if (p.length) P.append(el('strong', '', p[p.length - 1] + (n.folder ? '/' : '')));
  P.title = S.rootName + '/' + p.join('/');
  const M = $('pmeta');
  M.textContent = '';
  const bits = [];
  if (n.folder) { if (n.kids) bits.push(n.kids.length + (n.kids.length === 1 ? ' item' : ' items')); else S.busy = true; }
  else { if (n.size) bits.push(size(n.size)); if (n.modified) bits.push(fmtDate(n.modified)); }
  if (S.admin && n.id !== ROOT) bits.push(el('span', n.vis === 'public' ? 'pub' : '', n.vis));
  if (S.admin && n.folder && n.drive) bits.push('shared in Drive');
  M.append(mb(bits));
  const A = $('acts');
  A.textContent = '';
  if (n.folder && n.kids && n.kids.length > 1) A.append(sortSelect(n.id));
  A.append(copyMenu(n));
  if (n.folder && S.admin && n.id !== ROOT && S.v >= 4) {
    if (n.drive) {
      const d = el('details', 'pop');
      d.append(el('summary', '', 'In Drive'));
      const m = el('div', 'pmenu');
      m.append(btn('Copy Drive link', () => { d.open = false; copy(n.id, 'drive'); }));
      m.append(btn('Stop sharing in Drive', () => { d.open = false; undrive(n); }));
      d.append(m);
      A.append(d);
    } else A.append(btn('Share in Drive', () => shareDrive(n)));
  }
  if (!n.folder) { const a = el('a', 'btn pri', 'Download'); a.href = dlOf(n.id); a.target = '_blank'; a.rel = 'noopener'; A.append(a); }
  else if (n.id !== '~' && n.kids && n.kids.length) A.append(btn('Download zip', () => zipDl(n)));
  if (S.admin && n.id !== ROOT) {
    A.append(btn(n.vis === 'public' ? 'Make private' : 'Make public', () => visItems([n.id], n.vis === 'public' ? 'private' : 'public')));
    A.append(btn('Move', () => moveVia([n.id])));
    A.append(btn('Rename', () => rename(n)));
    A.append(btn('Delete', () => trashItems([n.id]), 'bad'));
  }
  const B = $('pbody');
  const mode = S.sorts[n.id] || 'name';
  const key = n.id + (n.folder ? ':' + mode + ':' + (n.kids ? n.kids.map((k) => N[k].name + N[k].vis).join('|') : '') + S.admin : '');
  if (S.shown === key) return;
  S.shown = key;
  B.textContent = '';
  if (!n.folder) {
    if (isImg(n)) {
      if (!n.thumb) thumbs(n.parent);
      const w = el('div', 'imgv');
      w.append(imgEl(n, 1600, () => w.replaceWith(frame(n))));
      B.append(w);
    } else {
      B.append(frame(n));
    }
    return;
  }
  if (!n.kids) return;
  if (!n.kids.length) { B.append(el('div', 'note', S.admin ? 'Empty folder. Drop files here to upload.' : 'Empty folder.')); return; }
  const imgs = n.kids.filter((k) => isImg(N[k]));
  if (imgs.length >= 3 && imgs.length * 2 >= n.kids.length) {
    const rest = n.kids.filter((k) => !isImg(N[k]));
    if (rest.length) B.append(listing(rest, mode));
    B.append(grid(imgs));
    thumbs(n.id);
  } else {
    B.append(listing(n.kids, mode));
  }
}

function renderGh() {
  if (!guest() || !ROOT) return;
  const one = ROOT === '~';
  const n = one ? N[N[ROOT].kids[0]] : N[ROOT];
  const H = $('ghn');
  H.textContent = n.name || S.rootName;
  if (!one) H.append(el('b', '', '/'));
  const bits = [one ? 'Shared file' : 'Shared folder'];
  if (one) { if (n.size) bits.push(size(n.size)); }
  else if (n.kids) {
    const d = n.kids.filter((k) => N[k] && N[k].folder).length;
    const f = n.kids.length - d;
    if (d) bits.push(d + (d === 1 ? ' folder' : ' folders'));
    if (f) bits.push(f + (f === 1 ? ' file' : ' files'));
    if (!n.kids.length) bits.push('empty');
  }
  if (S.exp) bits.push(vexp(S.exp));
  const a = el('a', '', 'from priyanshudebnath.me');
  a.href = '/';
  bits.push(a);
  $('ghm').textContent = '';
  $('ghm').append(mb(bits));
}

function render() {
  renderGh();
  document.body.classList.toggle('admin', !!S.admin);
  $('lock').hidden = !S.admin;
  $('expo').hidden = !S.admin;
  if (!ROOT) { ['ppath', 'pmeta', 'acts', 'pbody', 'into'].forEach((i) => { $(i).textContent = ''; }); $('count').textContent = ''; return; }
  const d = N[curDir()];
  $('into').textContent = 'Uploads go to ';
  $('into').append(el('span', '', S.rootName + '/' + (d ? pathOf(d.id).map((x) => x + '/').join('') : '')));
  renderTree();
  const was = S.shown;
  S.busy = false;
  renderPreview();
  document.querySelector('.phead').classList.toggle('busy', !!S.busy);
  if (S.shown !== was && was !== undefined && motion()) {
    const f = [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }];
    $('pbody').animate(f, { duration: 180, easing: 'ease-out' });
    document.querySelector('.ptitle').animate(f, { duration: 140, easing: 'ease-out' });
  }
}

function curDir() {
  const n = N[S.sel];
  return n ? (n.folder ? n.id : n.parent) : ROOT;
}

async function pick(id, toggle) {
  const n = N[id];
  if (!n) return;
  const was = S.sel === id;
  S.sel = id;
  if (S.view) { S.view = null; S.shown = null; }
  if (guest()) history.replaceState(null, '', '#' + V.token + (id === ROOT || ROOT === '~' ? '' : '/' + id));
  else if (!S.share) history.replaceState(null, '', id === ROOT ? location.pathname : '#' + id);
  const par = N[n.parent];
  if (id !== ROOT && (!par || !par.kids || !par.kids.includes(id))) {
    render();
    try { await reveal(id); } catch (e) { toast(e.message); }
    if (S.sel === id) render();
    return;
  }
  if (n.folder) {
    n.open = toggle && was ? !n.open : true;
    let p = N[n.parent];
    while (p) { p.open = true; p = N[p.parent]; }
  }
  render();
  if (n.folder && !n.kids) {
    try { await loadDir(id); } catch (e) { toast(e.message); }
    render();
  }
}

async function reveal(id) {
  const r = await api('list', { id });
  ingest(r);
  const c = r.crumbs;
  await Promise.all(c.slice(1, -1).map((x) => loadDir(x.id)));
  if (r.file && !N[id]) N[id] = Object.assign({ kids: null, open: false }, r.file, { parent: c.length > 1 ? c[c.length - 2].id : ROOT });
  for (let i = 1; i < c.length; i++) {
    const p = N[c[i - 1].id];
    const n = N[c[i].id];
    if (!p || !n || !p.kids) continue;
    if (!p.kids.includes(n.id)) { n.parent = p.id; if (!S.admin) n.vis = 'public'; p.kids.push(n.id); }
  }
  c.forEach((x) => { if (N[x.id] && N[x.id].folder) N[x.id].open = true; });
  S.sel = id;
}

async function init() {
  let h = location.hash.slice(1);
  try { h = decodeURIComponent(h); } catch (e) {}
  const slug = h && h.length <= 24 ? h.toLowerCase() : '';
  const id = slug ? '' : h;
  const wipe = () => { Object.keys(N).forEach((k) => delete N[k]); ROOT = null; };
  wipe();
  S.sel = null;
  S.shown = null;
  S.multi.clear();
  S.found = null;
  S.searching = false;
  S.share = null;
  S.base = null;
  S.exp = 0;
  S.spw = '';
  S.view = null;
  S.admin = false;
  S.rootName = 'files';
  S.snapT = 0;
  if (!pw()) { await viewer(); return; }
  document.body.classList.remove('viewer', 'as', 'guest');
  try {
    try { await loadDir(''); }
    catch (e) { if (e.message !== 'Not found' && e.message !== 'Wrong password') throw e; S.admin = false; }
    if (!S.admin) {
      ss.del('dump_pw');
      dropKey();
      wipe();
      await viewer();
      return;
    }
    S.sel = ROOT;
    let target = id && !id.includes('/') ? id : '';
    if (slug) {
      try { const r = await api('list', { s: slug }); target = r.crumbs[r.crumbs.length - 1].id; }
      catch (e) { target = e.message === 'Link not found' ? h : ''; if (!target) toast(e.message); }
    }
    if (target && target !== ROOT) {
      try { await reveal(target); }
      catch (e) { toast(e.message === 'Not found' ? 'That item no longer exists' : e.message); history.replaceState(null, '', location.pathname); }
    }
    render();
    queueSnap(0);
  } catch (e) {
    S.sel = null;
    render();
    $('tree').textContent = '';
    $('tree').append(el('div', 'note', 'Could not load: ' + e.message));
  }
}

const AS = new URLSearchParams(location.search).has('as');
const V = { token: '', slug: '', ids: new Set(), seq: 0 };
const GDOC = /^application\/vnd\.google-apps\./;
const guest = () => document.body.classList.contains('guest');

async function vcall(a, o) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ a }, o)) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j;
}

async function vpub(base, item) {
  try {
    const r = await fetch(SBU + 'rpc/get_files_public', { method: 'POST', headers: { apikey: SBK, 'Content-Type': 'application/json' }, body: JSON.stringify({ base, item }) });
    if (!r.ok) return null;
    const j = await r.json();
    return j && Array.isArray(j.crumbs) && j.crumbs.length ? j : null;
  } catch (e) { return null; }
}

function vspw() {
  try { return sessionStorage.getItem('dump_spw_' + V.slug) || ''; } catch (e) { return ''; }
}

async function blist(id) {
  const cur = id || S.base;
  const hit = await vpub(S.base, cur);
  if (hit) return hit;
  const r = await vcall('list', { id: cur, base: S.base });
  const i = r.crumbs.findIndex((c) => c.id === S.base);
  if (i < 0) throw new Error('Not found');
  r.crumbs = r.crumbs.slice(i);
  return r;
}

function vexp(ms) {
  if (!ms) return '';
  const d = ms - Date.now();
  if (d <= 0) return 'link expired';
  const m = Math.round(d / 60000);
  if (m < 60) return 'link expires in ' + Math.max(m, 1) + (m === 1 ? ' minute' : ' minutes');
  const h = Math.round(m / 60);
  if (h < 48) return 'link expires in ' + h + (h === 1 ? ' hour' : ' hours');
  return 'link expires on ' + fmtDate(ms);
}

function vstate(title, text, extra) {
  const W = $('viewer');
  W.textContent = '';
  const win = el('section', 'win');
  const t = el('div', 'wt');
  const p = el('nav', 'wp');
  p.append(el('span', 'cur', V.slug || 'files'));
  t.append(p);
  const body = el('div', 'wb wc');
  const b = el('div', 'vs');
  b.append(el('h2', '', title));
  if (text) b.append(el('p', '', text));
  if (extra) b.append(extra);
  body.append(b);
  const st = el('div', 'wsb');
  st.append(el('span', 'sp'));
  const a = el('a', '', 'priyanshudebnath.me');
  a.href = '/';
  st.append(a);
  win.append(t, body, st);
  W.append(win);
  return b;
}

let DOODLES = null;

function vart() {
  const a = el('div', 'vart');
  a.setAttribute('aria-hidden', 'true');
  if (!DOODLES) DOODLES = fetch('/files/doodles.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  DOODLES.then((list) => {
    if (!a.isConnected || !Array.isArray(list) || !list.length) return;
    list.forEach((d, i) => { const s2 = el('div', 'vsl' + (i ? '' : ' on')); s2.innerHTML = d.svg; a.append(s2); });
    a.classList.add('ready');
    if (!motion() || list.length < 2) return;
    let i = 0;
    const t = setInterval(() => {
      if (!a.isConnected) { clearInterval(t); return; }
      if (document.hidden) return;
      const k = a.querySelectorAll('.vsl');
      k[i].classList.remove('on');
      i = (i + 1) % k.length;
      k[i].classList.add('on');
    }, 4200);
  });
  return a;
}

function vlock() {
  document.title = 'files | Priyanshu Debnath';
  const fm = el('form');
  const inp = el('input');
  inp.placeholder = 'paste a link or code';
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.setAttribute('aria-label', 'Link or code');
  fm.append(el('b', '', '❯'), inp);
  const b = vstate('files/', 'This is a private library. Open a link you were given, or paste it here.', fm);
  b.classList.add('vlk');
  b.prepend(vart());
  const err = el('p', 'err');
  err.hidden = true;
  b.append(err);
  fm.onsubmit = (e) => {
    e.preventDefault();
    const v = inp.value.trim();
    if (!v) return;
    if (v.toLowerCase() === 'sudo') { inp.value = ''; unlock(); return; }
    let t = v;
    const k = v.indexOf('#');
    if (k >= 0) t = v.slice(k + 1);
    else if (/^https?:/i.test(v)) { err.textContent = 'That link has no file in it. Paste the full link you were sent.'; err.hidden = false; return; }
    t = t.replace(/^\/+|\/+$/g, '');
    if (!t) return;
    location.hash = t;
  };
  setTimeout(() => inp.focus({ preventScroll: true }), 0);
}

function vpass(wrong, msg) {
  const fm = el('form');
  const inp = el('input');
  inp.type = 'password';
  inp.placeholder = 'password';
  inp.autocomplete = 'off';
  inp.setAttribute('aria-label', 'Password');
  const go = el('button', 'pri', 'Open');
  go.type = 'submit';
  fm.append(el('b', '', '❯'), inp, go);
  const b = vstate('This link needs a password', 'Enter the password you were given with the link.', fm);
  if (wrong || msg) b.append(el('p', 'err', msg || 'Wrong password, try again.'));
  fm.onsubmit = (e) => {
    e.preventDefault();
    if (!inp.value) return;
    try { sessionStorage.setItem('dump_spw_' + V.slug, inp.value); } catch (x) {}
    init();
  };
  setTimeout(() => inp.focus({ preventScroll: true }), 0);
}

function verror(e) {
  const m = e.message || String(e);
  if (m === 'Password required') return vpass(false);
  if (m === 'Wrong link password') return vpass(true);
  if (/^Too many wrong/.test(m)) return vpass(true, m);
  if (m === 'Link expired') return vstate('This link has expired', 'Ask Priyanshu for a new link.');
  if (m === 'Link not found') return vstate('This link does not exist', 'Check that you copied the whole link.');
  if (m === 'Not found') return vstate('Not available', 'This link is incomplete, or the item was removed or is no longer shared.');
  const a = el('div', 'acts');
  a.append(btn('Try again', () => init(), 'pri'));
  return vstate('Could not load', /fetch|network|json/i.test(m) ? 'Check your connection and try again.' : m, a);
}

function vparse() {
  let h = location.hash.slice(1);
  try { h = decodeURIComponent(h); } catch (e) {}
  const parts = h.split('/').filter(Boolean);
  const tok = parts[0] || '';
  return { tok, cur: parts.length > 1 ? parts[parts.length - 1] : '' };
}

function lmode() {
  const m = S.lm || ls.get('files_lmode') || 'tree';
  return m === 'dir' ? 'dir' : 'tree';
}

function lmShow() {
  const m = lmode();
  document.querySelectorAll('#lm button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m)));
  $('lm').querySelector('summary').innerHTML = VIEWI[m];
}

function setLm(m) {
  S.lm = m;
  ls.set('files_lmode', m);
  $('lm').open = false;
  lmShow();
  if (m === 'tree' && S.sel) { let p = N[N[S.sel] && N[S.sel].parent]; while (p) { p.open = true; p = N[p.parent]; } if (N[S.sel] && N[S.sel].folder) N[S.sel].open = true; }
  renderTree();
}

async function viewer() {
  ['tree', 'ppath', 'pmeta', 'acts', 'pbody', 'into', 'count'].forEach((i) => { $(i).textContent = ''; });
  S.shown = null;
  document.body.classList.remove('admin');
  document.body.classList.toggle('as', AS);
  $('lock').hidden = true;
  $('expo').hidden = true;
  const { tok, cur } = vparse();
  const stateMode = () => { document.body.classList.add('viewer'); document.body.classList.remove('guest'); };
  if (!tok) { V.token = ''; V.slug = ''; stateMode(); vlock(); return; }
  const slug = tok.length <= 24 && !V.ids.has(tok) ? tok.toLowerCase() : '';
  V.token = tok;
  V.slug = slug;
  const seq = ++V.seq;
  let r;
  try {
    if (slug) { S.share = slug; S.spw = vspw(); r = await api('list'); }
    else { S.base = tok; r = await api('list', { id: tok }); }
    if (seq !== V.seq) return;
  } catch (e) {
    if (seq !== V.seq) return;
    S.share = null;
    S.base = null;
    if (slug && e.message === 'Link not found' && /^[A-Za-z0-9_-]+$/.test(tok)) { V.ids.add(tok); await viewer(); return; }
    stateMode();
    verror(e);
    return;
  }
  document.body.classList.remove('viewer');
  document.body.classList.add('guest');
  lmShow();
  S.exp = r.exp || 0;
  if (r.file && r.crumbs.length === 1) {
    S.admin = false;
    S.v = r.v || 1;
    ROOT = '~';
    S.rootName = 'shared';
    N[ROOT] = { id: ROOT, name: 'shared', folder: true, vis: 'public', parent: null, kids: [r.file.id], open: true };
    N[r.file.id] = Object.assign({ kids: null, open: false }, r.file, { parent: ROOT });
    S.sel = r.file.id;
  } else {
    ingest(r);
    S.sel = ROOT;
  }
  document.title = (ROOT === '~' ? N[S.sel].name : S.rootName) + ' | Priyanshu Debnath';
  if (cur && ROOT !== '~' && cur !== ROOT) {
    try { await reveal(cur); }
    catch (e) { toast(e.message === 'Not found' ? 'That item is not part of this link' : e.message); S.sel = ROOT; }
    if (seq !== V.seq) return;
  }
  render();
}

function urlOf(n, kind) {
  if (kind === 'drive') return n.folder ? 'https://drive.google.com/drive/folders/' + n.id : 'https://drive.google.com/file/d/' + n.id + '/view';
  if (kind === 'download') return dlOf(n.id);
  return linkOf(n.id);
}

async function copy(id, kind) {
  const n = N[id];
  if (!n) return;
  const url = urlOf(n, kind);
  const label = kind === 'drive' ? 'Drive link' : kind === 'download' ? 'Download link' : 'Site link';
  let note = '';
  if (S.admin && id !== ROOT) {
    if (n.folder && kind === 'drive') note = n.drive ? '' : ', only you can open it';
    else if (n.vis !== 'public') note = ', private so only you can open it';
  }
  try { await navigator.clipboard.writeText(url); toast(label + ' copied' + note); }
  catch (e) { ask('Copy this link', { value: url }); }
}

function driveOff(list) {
  if (!list || !list.length) return;
  list.forEach((c) => { if (N[c.id]) N[c.id].drive = false; });
  S.shown = null;
  render();
  toast('Stopped sharing ' + list.map((c) => c.name).join(', ') + ' in Drive, a private item is now inside', true);
  setTimeout(untoast, 6000);
}

async function driveFolder(n) {
  if (S.v < 4) { toast(NEEDS); return; }
  if (!n.drive) {
    toast('Sharing in Drive', true);
    try { await api('drive', { id: n.id }); }
    catch (e) { toast(e.message, true); setTimeout(untoast, 7000); return; }
    n.drive = true;
    S.shown = null;
    render();
  }
  const url = urlOf(n, 'drive');
  try { await navigator.clipboard.writeText(url); toast('Shared in Drive, link copied'); }
  catch (e) { untoast(); ask('Copy this link', { value: url }); }
}

function pubAll(id) {
  const n = N[id];
  if (!n) return;
  n.vis = 'public';
  (n.kids || []).forEach(pubAll);
}

async function shareDrive(n) {
  if (S.v < 4) { toast(NEEDS); return; }
  toast('Checking everything inside', true);
  let r;
  try { r = await api('drivecheck', { id: n.id }); }
  catch (e) { toast(e.message); return; }
  untoast();
  if (r.drive || (r.pub && !r.privates)) { await driveFolder(n); return; }
  const what = [];
  if (!r.pub) what.push('this folder is private');
  if (r.privates) what.push(r.privates + (r.capped ? '+' : '') + (r.privates === 1 ? ' private item' : ' private items') + ' inside, like ' + r.sample.slice(0, 3).join(', '));
  let msg = what.join(' and ');
  msg = msg.charAt(0).toUpperCase() + msg.slice(1) + '. Drive cannot hide part of a folder, so anyone with its Drive link would see everything inside.';
  const opts = [['', 'Cancel']];
  if (r.site) { opts.push(['site', 'Copy site link instead']); msg += ' The site link shows only the public items.'; }
  else if (!r.pub && r.above) { opts.push(['sitepub', 'Make folder public, copy site link']); msg += ' A site link would show only the public items.'; }
  else msg += ' A site link would not work either, because a folder above this one is private.';
  if (r.above) msg += ' Making everything public also shows it all on your site.';
  opts.push(['all', 'Make everything public and share']);
  const c = await choose('Share "' + n.name + '" in Drive', msg, opts);
  if (c === 'site') { copy(n.id, 'site'); return; }
  if (c === 'sitepub') { await visItems([n.id], 'public'); copy(n.id, 'site'); return; }
  if (c !== 'all') return;
  let total = 0;
  try {
    for (let i = 0; i < 40; i++) {
      toast(total ? 'Making public, ' + total + ' done' : 'Making everything public', true);
      const p = await api('publicize', { id: n.id });
      total += p.done;
      if (!p.more) break;
    }
  } catch (e) { toast(e.message); return; }
  pubAll(n.id);
  S.shown = null;
  render();
  await driveFolder(n);
}

async function undrive(n) {
  toast('Turning off', true);
  try { await api('undrive', { id: n.id }); n.drive = false; toast('Stopped sharing in Drive'); }
  catch (e) { toast(e.message); }
  S.shown = null;
  render();
}

function copyMenu(n) {
  if (n.folder && !S.admin) return btn('Copy link', () => copy(n.id));
  const d = el('details', 'pop');
  d.append(el('summary', '', 'Copy link'));
  const m = el('div', 'pmenu');
  const add = (t, kind) => m.append(btn(t, () => { d.open = false; copy(n.id, kind); }));
  add('Link on this site', 'site');
  if (!(n.folder && S.admin && n.id !== ROOT && S.v >= 4)) add('Google Drive link', 'drive');
  if (!n.folder) add('Direct download link', 'download');
  if (S.admin && n.id !== ROOT) m.append(btn('Create share link', () => { d.open = false; shareVia(n); }));
  if (S.admin && n.id !== ROOT) m.append(btn('Preview as visitor', () => { d.open = false; preview(n.id); }));
  d.append(m);
  return d;
}

async function rename(n) {
  const name = await ask('Rename', { value: n.name, ok: 'Rename' });
  if (!name || name === n.name) return;
  try { await api('rename', { id: n.id, name }); n.name = name; sortKids(n.parent); S.shown = null; render(); }
  catch (e) { toast(e.message); }
}

const NEEDS = 'Update and redeploy the Apps Script to use this';

function isUnder(id, anc) {
  let x = id;
  for (let i = 0; i < 40 && x; i++) {
    if (x === anc) return true;
    x = N[x] ? N[x].parent : null;
  }
  return false;
}

function topLevel(ids) {
  const set = new Set(ids);
  return ids.filter((id) => {
    let p = N[id] ? N[id].parent : null;
    for (let i = 0; i < 40 && p; i++) {
      if (set.has(p)) return false;
      p = N[p] ? N[p].parent : null;
    }
    return true;
  });
}

async function batch(a, ids, extra, label) {
  const done = [];
  const failed = [];
  const closed = [];
  const step = S.v >= 2 ? 15 : 1;
  for (let i = 0; i < ids.length; i += step) {
    const part = ids.slice(i, i + step);
    if (ids.length > 1) toast(label + ' ' + Math.min(i + step, ids.length) + ' of ' + ids.length, true);
    try {
      if (S.v >= 2) {
        const r = await api(a, Object.assign({ ids: part }, extra));
        done.push.apply(done, r.done);
        failed.push.apply(failed, r.failed);
        (r.closed || []).forEach((c) => { if (!closed.some((x) => x.id === c.id)) closed.push(c); });
      } else {
        await api(a, Object.assign({ id: part[0] }, extra));
        done.push(part[0]);
      }
    } catch (e) {
      part.forEach((id) => failed.push({ id, error: e.message }));
    }
  }
  untoast();
  return { done, failed, closed };
}

function report(r, verb) {
  if (r.failed.length) toast((r.done.length ? r.done.length + ' ' + verb + ', ' : '') + r.failed.length + ' failed: ' + r.failed[0].error);
  else toast(r.done.length + (r.done.length === 1 ? ' item ' : ' items ') + verb);
}

function detach(id) {
  const p = N[N[id].parent];
  if (p && p.kids) p.kids = p.kids.filter((k) => k !== id);
}

async function visItems(ids, vis) {
  ids = ids.filter((id) => N[id] && id !== ROOT && N[id].vis !== vis);
  if (!ids.length) { toast('Already ' + vis); return; }
  const r = await batch('vis', ids, { vis }, 'Updating');
  r.done.forEach((id) => { if (N[id]) N[id].vis = vis; });
  S.shown = null;
  render();
  if (r.failed.length) report(r, 'updated'); else toast(ids.length === 1 ? 'Now ' + vis : r.done.length + ' items now ' + vis);
  driveOff(r.closed);
}

async function trashItems(ids) {
  ids = topLevel(ids.filter((id) => N[id] && id !== ROOT));
  if (!ids.length) return;
  const ok = await ask('Delete', { msg: ids.length === 1 ? 'Move "' + N[ids[0]].name + '" to your Drive trash?' : 'Move ' + ids.length + ' items to your Drive trash?', input: false, ok: 'Delete' });
  if (!ok) return;
  const r = await batch('trash', ids, {}, 'Deleting');
  let next = null;
  r.done.forEach((id) => {
    if (!N[id]) return;
    if (S.sel && isUnder(S.sel, id)) next = N[id].parent;
    detach(id);
    if (S.found) S.found = S.found.filter((x) => !isUnder(x, id));
  });
  if (next || (S.sel && !N[S.sel])) S.sel = N[next] ? next : ROOT;
  r.done.forEach((id) => { delete N[id]; });
  S.multi.clear();
  S.shown = null;
  history.replaceState(null, '', S.sel === ROOT ? location.pathname : '#' + S.sel);
  render();
  report(r, 'deleted');
}

async function moveItems(ids, to) {
  if (S.v < 2) { toast(NEEDS); return; }
  ids = topLevel(ids.filter((id) => N[id] && id !== ROOT));
  const bad = ids.filter((id) => N[id].folder && isUnder(to, id));
  ids = ids.filter((id) => N[id].parent !== to && !bad.includes(id));
  if (!ids.length) { toast(bad.length ? 'A folder cannot be moved into itself' : 'Already in that folder'); return; }
  const r = await batch('move', ids, { to }, 'Moving');
  r.done.forEach((id) => {
    if (!N[id]) return;
    detach(id);
    N[id].parent = to;
    const t = N[to];
    if (t && t.kids && !t.kids.includes(id)) t.kids.push(id);
  });
  if (N[to] && N[to].kids) { sortKids(to); N[to].open = true; }
  if (S.found) S.found = null;
  S.multi.clear();
  S.shown = null;
  render();
  report(r, 'moved');
  driveOff(r.closed);
}

function chooseDir(ids) {
  return new Promise(async (res) => {
    if (S.v < 2) { toast(NEEDS); res(null); return; }
    toast('Loading folders', true);
    let r;
    try { r = await api('dirs'); } catch (e) { toast(e.message); res(null); return; }
    untoast();
    const par = {};
    r.dirs.forEach((d) => { par[d.id] = d.parent; });
    const moving = new Set(ids);
    const banned = (id) => { for (let i = 0; i < 40 && id; i++) { if (moving.has(id)) return true; id = par[id]; } return false; };
    const same = ids.every((id) => N[id] && N[id].parent === N[ids[0]].parent) ? N[ids[0]].parent : null;
    const opts = [{ id: ROOT, path: '' }].concat(r.dirs).filter((d) => !banned(d.id) && d.id !== same);
    const d = $('mv');
    let chosen = null;
    const draw = () => {
      const t = $('mvq').value.toLowerCase().split(/\s+/).filter(Boolean);
      const L = $('mvl');
      L.textContent = '';
      const show = opts.filter((o) => t.every((x) => (S.rootName + '/' + o.path).toLowerCase().includes(x)));
      if (!show.length) L.append(el('div', 'note', opts.length ? 'No folder matches' : 'No other folder to move to'));
      show.forEach((o) => {
        const b = el('button', 'mvo', S.rootName + '/' + o.path);
        b.type = 'button';
        b.onclick = () => { chosen = o.id; d.close(); };
        L.append(b);
      });
    };
    $('mvt').textContent = ids.length === 1 ? 'Move "' + N[ids[0]].name + '" to' : 'Move ' + ids.length + ' items to';
    $('mvq').value = '';
    $('mvq').oninput = draw;
    d.onclose = () => res(chosen);
    draw();
    d.showModal();
    $('mvq').focus();
  });
}

async function moveVia(ids) {
  const to = await chooseDir(ids);
  if (to) await moveItems(ids, to);
}

async function searchAll() {
  const q = S.q;
  if (S.base || (guest() && lmode() === 'dir')) return;
  if (q.length < 2) { toast('Type at least 2 characters'); return; }
  if (S.v < 2) { toast(NEEDS); return; }
  S.searching = true;
  S.found = null;
  renderTree();
  try {
    const r = await api('search', { q });
    if (S.q !== q) return;
    r.items.forEach((it) => {
      const o = N[it.id] || (N[it.id] = { kids: null, open: false });
      Object.assign(o, it);
      o.spath = it.path || '';
      delete o.path;
    });
    S.found = r.items.map((i) => i.id);
  } catch (e) {
    toast(e.message);
  } finally {
    if (S.q === q) { S.searching = false; S.multi.clear(); render(); }
  }
}

async function mkdir() {
  const dir = curDir();
  const name = await ask('New folder', { ok: 'Create' });
  if (!name) return;
  try {
    const r = await api('mkdir', { id: dir, name, vis: $('vis').value });
    await loadDir(dir === ROOT ? '' : dir);
    N[dir].open = true;
    render();
    driveOff(r.closed);
  } catch (e) { toast(e.message); }
}

const U = { jobs: [], active: 0, names: {}, live: {}, raf: 0, auto: 0, rt: 0, priv: new Set() };
const JUNK = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i;
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id';
const pending = () => U.jobs.some((j) => j.state === 'wait' || j.state === 'run');

const IMG = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic)$/i;
const isImg = (n) => !n.folder && (/^image\//.test(n.mime || '') || IMG.test(n.name));

function imgEl(n, px, onfail) {
  const im = el('img');
  const alt = 'https://drive.google.com/thumbnail?id=' + n.id + '&sz=w' + px;
  let step = n.thumb ? 0 : 1;
  im.alt = n.name;
  im.loading = 'lazy';
  im.referrerPolicy = 'no-referrer';
  im.onerror = () => {
    if (step === 0) { step = 1; im.src = alt; }
    else { im.onerror = null; onfail(im); }
  };
  im.src = n.thumb ? n.thumb.replace(/=s\d+$/, '=s' + px) : alt;
  return im;
}

function grid(ids) {
  const G = el('div', 'grid');
  ids.forEach((k) => {
    const c = N[k];
    const t = el('button', 'tile');
    t.type = 'button';
    t.title = c.name;
    t.append(imgEl(c, 320, (im) => im.replaceWith(el('span', 'tname', c.name))));
    t.onclick = () => { S.multi.clear(); pick(c.id, false); };
    G.append(t);
  });
  return G;
}

function frame(n) {
  const w = el('div', 'fw');
  const f = el('iframe');
  f.allow = 'autoplay';
  f.allowFullscreen = true;
  f.title = n.name || 'Preview';
  f.src = 'https://drive.google.com/file/d/' + n.id + '/preview';
  w.append(f);
  return w;
}

function choose(title, msg, opts) {
  return new Promise((res) => {
    const d = $('ch');
    let v = null;
    $('cht').textContent = title;
    $('chm').textContent = msg;
    $('chm').hidden = !msg;
    const B = $('chb');
    B.textContent = '';
    opts.forEach((o, i) => {
      const b = el('button', i === opts.length - 1 ? 'pri' : '', o[1]);
      b.type = 'button';
      b.onclick = () => { v = o[0]; d.close(); };
      B.append(b);
    });
    d.onclose = () => res(v);
    d.showModal();
  });
}

function zipWriter() {
  const T = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    T[i] = c >>> 0;
  }
  const crc = (u) => {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
  const enc = new TextEncoder();
  const parts = [];
  const cen = [];
  let off = 0;
  let count = 0;
  return {
    add(name, data, mod) {
      const nb = enc.encode(name);
      const c = crc(data);
      const t = new Date(mod || Date.now());
      const time = (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1);
      const date = ((Math.max(1980, t.getFullYear()) - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate();
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true);
      h.setUint16(10, time, true);
      h.setUint16(12, date, true);
      h.setUint32(14, c, true);
      h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true);
      h.setUint16(26, nb.length, true);
      parts.push(new Blob([h.buffer, nb, data]));
      const e = new DataView(new ArrayBuffer(46));
      e.setUint32(0, 0x02014b50, true);
      e.setUint16(4, 20, true);
      e.setUint16(6, 20, true);
      e.setUint16(8, 0x0800, true);
      e.setUint16(12, time, true);
      e.setUint16(14, date, true);
      e.setUint32(16, c, true);
      e.setUint32(20, data.length, true);
      e.setUint32(24, data.length, true);
      e.setUint16(28, nb.length, true);
      e.setUint32(42, off, true);
      cen.push(e.buffer, nb);
      off += 30 + nb.length + data.length;
      count++;
    },
    finish() {
      let cs = 0;
      cen.forEach((x) => { cs += x.byteLength; });
      const e = new DataView(new ArrayBuffer(22));
      e.setUint32(0, 0x06054b50, true);
      e.setUint16(8, count, true);
      e.setUint16(10, count, true);
      e.setUint32(12, cs, true);
      e.setUint32(16, off, true);
      return new Blob(parts.concat(cen, [e.buffer]), { type: 'application/zip' });
    }
  };
}

function saveBlob(url, name) {
  const a = el('a');
  a.href = url;
  if (name) a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}

async function clientZip(n) {
  toast('Listing files', true);
  const list = [];
  const used = new Set();
  try {
    await (async function rec(id, path) {
      if (!N[id].kids) await loadDir(id === ROOT ? '' : id);
      for (const k of N[id].kids.slice()) {
        const c = N[k];
        if (c.folder) { await rec(k, path + c.name + '/'); continue; }
        if (/^application\/vnd\.google-apps/.test(c.mime || '')) continue;
        let name = path + c.name;
        for (let i = 1; used.has(name); i++) name = path + c.name.replace(/(\.[^.]*)?$/, ' (' + i + ')$1');
        used.add(name);
        list.push({ id: k, name, size: c.size || 0, mod: c.modified });
      }
    })(n.id, '');
    if (!list.length) { toast('No files to zip in this folder'); return; }
    if (list.reduce((a, x) => a + x.size, 0) > 2 * 1024 * 1024 * 1024 || list.length > 20000) { toast('Too large to zip in the browser (limit 2 GB)'); return; }
    const z = zipWriter();
    let done = 0;
    for (const f of list) {
      toast('Zipping ' + ++done + ' of ' + list.length, true);
      const r = await fetch('https://www.googleapis.com/drive/v3/files/' + f.id + '?alt=media', { headers: { Authorization: 'Bearer ' + (await token()) } });
      if (!r.ok) throw new Error('Could not read ' + f.name + ' (' + r.status + ')');
      z.add(f.name, new Uint8Array(await r.arrayBuffer()), f.mod);
    }
    const url = URL.createObjectURL(z.finish());
    saveBlob(url, (n.id === ROOT ? S.rootName : n.name) + '.zip');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(list.length + (list.length === 1 ? ' file zipped' : ' files zipped'));
  } catch (e) {
    toast(e.message);
  }
}

async function zipDl(n) {
  if (S.v < 3) { toast(NEEDS); return; }
  if (S.admin) { await clientZip(n); return; }
  toast('Preparing zip', true);
  try {
    const r = await api('zip', n.id === ROOT && S.share ? {} : { id: n.id });
    saveBlob(r.url);
    toast(r.files + (r.files === 1 ? ' file zipped' : ' files zipped') + ', download starting');
  } catch (e) {
    toast(e.message);
  }
}

async function saveUrl() {
  if (S.v < 3) { toast(NEEDS); return; }
  const dir = curDir();
  const url = await ask('Save from a link', { msg: 'Paste a direct link to a file, up to 50 MB. It is saved into ' + S.rootName + '/' + pathOf(dir).map((x) => x + '/').join(''), ok: 'Save' });
  if (!url) return;
  toast('Fetching', true);
  try {
    const r = await api('fetch', { id: dir, url, vis: $('vis').value });
    const it = r.item;
    N[it.id] = Object.assign({ kids: null, open: false }, it, { parent: dir });
    const d = N[dir];
    if (d && d.kids && !d.kids.includes(it.id)) { d.kids.push(it.id); sortKids(dir); }
    if (d) d.open = true;
    S.multi.clear();
    S.view = null;
    S.sel = it.id;
    S.shown = null;
    history.replaceState(null, '', '#' + it.id);
    render();
    toast('Saved ' + it.name);
    driveOff(r.closed);
  } catch (e) {
    toast(e.message);
  }
}

function preview(token) {
  window.open(location.pathname + '?as#' + token, '_blank', 'noopener');
}

function shareUrl(slug) {
  return location.origin + location.pathname + '#' + slug;
}

async function clip(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch (e) { ask('Copy this link', { value: text }); }
}

function shareForm(n) {
  return new Promise((res) => {
    const d = $('sh');
    let ok = false;
    $('sht').textContent = 'Share "' + n.name + '"';
    $('shf').onsubmit = () => { ok = true; };
    $('shal').hidden = !n.folder;
    d.onclose = () => res(ok ? { slug: $('shn').value.trim(), hours: Number($('she').value), spw: $('shp').value, all: !!n.folder && $('sha').value === 'all' } : null);
    d.showModal();
    $('shn').focus();
  });
}

async function shareVia(n) {
  if (S.v < 3) { toast(NEEDS); return; }
  $('shn').value = '';
  $('she').value = '0';
  $('shp').value = '';
  $('sha').value = 'pub';
  for (;;) {
    const f = await shareForm(n);
    if (!f) return;
    toast('Creating link', true);
    try {
      const r = await api('share', { id: n.id, slug: f.slug, hours: f.hours, spw: f.spw, all: f.all });
      untoast();
      await clip(shareUrl(r.slug), 'Share link copied');
      const c = await choose('Link copied', shareUrl(r.slug), [['', 'Done'], ['p', 'Preview as recipient']]);
      if (c === 'p') preview(r.slug);
      return;
    } catch (e) {
      toast(e.message);
    }
  }
}

async function openExposed() {
  if (S.v < 3) { toast(NEEDS); return; }
  S.view = 'exposed';
  S.exp = null;
  S.multi.clear();
  S.shown = null;
  render();
  try { S.exp = await api('exposed'); }
  catch (e) { toast(e.message); S.view = null; }
  S.shown = null;
  render();
}

async function privatize(ids) {
  const failed = [];
  for (let i = 0; i < ids.length; i += 15) {
    if (ids.length > 1) toast('Updating ' + Math.min(i + 15, ids.length) + ' of ' + ids.length, true);
    try {
      const r = await api('vis', { ids: ids.slice(i, i + 15), vis: 'private' });
      r.done.forEach((id) => { if (N[id]) N[id].vis = 'private'; });
      (r.closed || []).forEach((c) => { if (N[c.id]) N[c.id].drive = false; });
      failed.push.apply(failed, r.failed);
    } catch (e) { failed.push({ error: e.message }); }
  }
  untoast();
  if (failed.length) toast(failed.length + ' failed: ' + failed[0].error);
  await openExposed();
}

function when(ms) {
  return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function renderExposed() {
  const P = $('ppath');
  P.textContent = '';
  P.append(el('strong', '', 'Shared and public'));
  P.title = '';
  const x = S.exp;
  $('pmeta').textContent = '';
  if (x) $('pmeta').append(mb([x.links.length + (x.links.length === 1 ? ' share link' : ' share links'), x.items.length + (x.items.length === 1 ? ' public item' : ' public items')]));
  else S.busy = true;
  const A = $('acts');
  A.textContent = '';
  if (x && x.items.length > 1) A.append(btn('Make all private', async () => {
    const ok = await ask('Make all private', { msg: 'Make all ' + x.items.length + ' public items private? Share links keep working.', input: false, ok: 'Make private' });
    if (ok) privatize(x.items.map((i) => i.id));
  }));
  A.append(btn('Close', () => { S.view = null; S.shown = null; render(); }));
  const B = $('pbody');
  if (S.shown === 'exposed') return;
  S.shown = 'exposed';
  B.textContent = '';
  if (!x) return;
  const W = el('div', 'xw');
  const row = (name, dim, meta, acts) => {
    const r = el('div', 'xr');
    const n = el('span', 'xn');
    if (dim) n.append(el('i', '', dim));
    n.append(name);
    n.title = (dim || '') + name;
    const xm = el('span', 'xm');
    xm.append(meta);
    r.append(n, xm);
    acts.forEach((a) => r.append(a));
    W.append(r);
  };
  W.append(el('div', 'xh', 'Share links'));
  if (!x.links.length) W.append(el('div', 'xe', 'No share links.'));
  x.links.forEach((l) => {
    const meta = [l.gone ? 'item deleted' : (l.exp ? 'expires ' + when(l.exp) : 'no expiry')];
    if (l.pw) meta.push('password');
    if (l.folder && l.all === false) meta.push('public items only');
    row((l.gone ? '' : l.path + l.name + (l.folder ? '/' : '')), '#' + l.slug + '  ', mb(meta), [
      btn('Copy', () => clip(shareUrl(l.slug), 'Share link copied')),
      btn('Preview', () => preview(l.slug)),
      btn('Revoke', async () => { toast('Revoking', true); try { await api('unshare', { slug: l.slug }); untoast(); } catch (e) { toast(e.message); } openExposed(); }, 'bad')
    ]);
  });
  W.append(el('div', 'xh', 'Public items'));
  if (!x.items.length) W.append(el('div', 'xe', 'Nothing is public.'));
  x.items.forEach((i) => {
    const meta = i.why === 'drive' ? 'shared in Drive, not marked here' : i.site ? 'visible on the site' : i.folder ? 'hidden, a folder above is private' : 'Drive link only';
    const acts = [];
    if (i.drive) acts.push(btn('Stop sharing in Drive', async () => { toast('Turning off', true); try { await api('undrive', { id: i.id }); if (N[i.id]) N[i.id].drive = false; untoast(); } catch (e) { toast(e.message); } openExposed(); }));
    acts.push(btn('Make private', () => privatize([i.id])));
    row(i.name + (i.folder ? '/' : ''), i.path, i.drive ? mb([meta, 'shared in Drive']) : meta, acts);
  });
  B.append(W);
}

async function token(force) {
  if (force || !S.tok || Date.now() - S.tokAt > 40 * 60 * 1000) {
    S.tok = (await api('token')).token;
    S.tokAt = Date.now();
  }
  return S.tok;
}

function put(j, url, headers, body, onp) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    j.xhr = x;
    x.open('PUT', url);
    Object.keys(headers).forEach((k) => x.setRequestHeader(k, headers[k]));
    if (onp) x.upload.onprogress = (e) => onp(e.loaded);
    x.onload = () => res({ status: x.status, range: x.getResponseHeader('Range'), text: x.responseText });
    x.onerror = () => rej(new Error('Network error'));
    x.onabort = () => rej(new Error('Cancelled'));
    x.send(body);
  });
}

async function gerr(r, fallback) {
  try { const t = await r.json(); return (t.error && t.error.message) || fallback; }
  catch (e) { return fallback; }
}

async function startSession(j, pid) {
  for (let a = 0; a < 2; a++) {
    const t = await token(a > 0);
    const h = { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(j.file.size) };
    if (j.file.type) h['X-Upload-Content-Type'] = j.file.type;
    const r = j.replaceId
      ? await fetch('https://www.googleapis.com/upload/drive/v3/files/' + j.replaceId + '?uploadType=resumable&fields=id', { method: 'PATCH', headers: h, body: '{}' })
      : await fetch(UPLOAD_URL, { method: 'POST', headers: h, body: JSON.stringify({ name: j.name, parents: [pid], description: j.vis }) });
    if (r.status === 401 && !a) continue;
    if (!r.ok) throw new Error(await gerr(r, 'Could not start upload (' + r.status + ')'));
    const u = r.headers.get('Location');
    if (!u) throw new Error('No upload session returned');
    return u;
  }
}

async function makePublic(id) {
  try {
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '/permissions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' })
    });
    if (r.ok) return;
  } catch (e) {}
  await api('vis', { id, vis: 'public' });
}

async function upload(j, pid) {
  const file = j.file;
  const total = file.size;
  const next = (r, fallback) => (r.range ? Number(r.range.split('-')[1]) + 1 : fallback);
  const stop = () => { if (j.state === 'cancel') throw new Error('Cancelled'); };
  let off = 0;
  let fails = 0;
  let done = null;
  const probe = async () => {
    const p = await put(j, j.url, { 'Content-Range': 'bytes */' + total }, new Blob([]));
    if (p.status === 200 || p.status === 201) done = JSON.parse(p.text);
    else if (p.status === 308) off = next(p, 0);
    else if (p.status === 404 || p.status === 410) j.url = null;
  };
  if (j.url && total) { try { await probe(); } catch (e) { stop(); } }
  if (!j.url) { j.url = await startSession(j, pid); off = 0; }
  stop();
  if (!total && !done) {
    const r = await put(j, j.url, {}, new Blob([]));
    if (r.status >= 300) throw new Error('Upload failed (' + r.status + ')');
    done = JSON.parse(r.text);
  }
  while (!done) {
    stop();
    const end = Math.min(off + CHUNK, total);
    let r;
    try {
      r = await put(j, j.url, { 'Content-Range': 'bytes ' + off + '-' + (end - 1) + '/' + total }, file.slice(off, end), (n) => { j.sent = off + n; draw(); });
    } catch (e) {
      stop();
      r = { status: 503 };
    }
    if (r.status === 200 || r.status === 201) { done = JSON.parse(r.text); break; }
    if (r.status === 308) { off = next(r, end); fails = 0; j.sent = off; draw(); continue; }
    if (r.status >= 500 || r.status === 429) {
      if (++fails > 10) throw new Error(navigator.onLine === false ? 'You are offline' : 'Upload kept failing');
      await sleep(Math.min(30000, 1500 * fails));
      stop();
      try { await probe(); } catch (e) { stop(); }
      if (!j.url) throw new Error('Upload session expired');
      continue;
    }
    j.url = null;
    throw new Error(r.status === 403 ? 'Drive refused the upload (storage or rate limit)' : 'Upload failed (' + r.status + ')');
  }
  j.sent = total;
  if (j.vis === 'public' && !j.replaceId) await makePublic(done.id);
  return done.id;
}

function kidsReady(id) {
  return N[id].kids ? Promise.resolve() : loadDir(id === ROOT ? '' : id);
}

function sortKids(pid) {
  const d = N[pid];
  if (!d || !d.kids) return;
  const m = S.sorts[pid] || 'name';
  const t = (x) => (x.modified ? Date.parse(x.modified) || 0 : 0);
  d.kids = d.kids.filter((k) => N[k]);
  d.kids.sort((a, b) => {
    const A = N[a];
    const B = N[b];
    if (!!A.folder !== !!B.folder) return A.folder ? -1 : 1;
    let c = 0;
    if (m === 'new') c = t(B) - t(A);
    else if (m === 'old') c = t(A) - t(B);
    else if (m === 'big') c = (B.size || 0) - (A.size || 0);
    else if (m === 'small') c = (A.size || 0) - (B.size || 0);
    return c || A.name.localeCompare(B.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function ensureDir(target, path, vis, memo) {
  if (!path.length) return kidsReady(target).then(() => target);
  const key = path.join('/');
  if (!memo[key]) {
    memo[key] = ensureDir(target, path.slice(0, -1), vis, memo).then(async (pid) => {
      const name = path[path.length - 1];
      const ex = N[pid].kids.map((k) => N[k]).find((c) => c.folder && c.name === name);
      N[pid].open = true;
      if (ex) { await kidsReady(ex.id); ex.open = true; return ex.id; }
      const r = await api('mkdir', { id: pid, name, vis });
      if (r.closed && r.closed.length) setTimeout(() => driveOff(r.closed), 0);
      N[r.id] = { id: r.id, name, folder: true, vis, parent: pid, kids: [], open: false, size: 0, modified: new Date().toISOString() };
      N[pid].kids.push(r.id);
      sortKids(pid);
      return r.id;
    }).catch((e) => { delete memo[key]; throw e; });
  }
  return memo[key];
}

function uniq(name, pid) {
  const used = new Set(N[pid].kids.map((k) => N[k].name));
  (U.live[pid] || []).forEach((x) => used.add(x));
  let out = name;
  if (used.has(out)) {
    const d = name.lastIndexOf('.');
    const b = d > 0 ? name.slice(0, d) : name;
    const x = d > 0 ? name.slice(d) : '';
    let i = 1;
    do { out = b + ' (' + i++ + ')' + x; } while (used.has(out));
  }
  (U.live[pid] || (U.live[pid] = new Set())).add(out);
  return out;
}

function softRender() {
  if (U.rt) return;
  U.rt = setTimeout(() => { U.rt = 0; render(); }, 350);
}

async function run(j) {
  j.state = 'run';
  markDirty();
  j.err = null;
  U.active++;
  draw();
  try {
    const pid = await ensureDir(j.target, j.path, j.vis, j.memo);
    j.pid = pid;
    if (j.state === 'cancel') throw new Error('Cancelled');
    if (!j.name) {
      const ex = N[pid].kids.map((k) => N[k]).find((c) => !c.folder && c.name === j.file.name);
      const taken = U.live[pid] && U.live[pid].has(j.file.name);
      let c = 'keep';
      if (ex && !taken) {
        if (!j.batch.dup) {
          j.batch.dup = choose('"' + j.file.name + '" already exists', j.batch.n > 1 ? 'Your choice applies to every duplicate in this upload.' : 'Replace keeps the same link and visibility.', [['skip', 'Skip'], ['keep', 'Keep both'], ['replace', 'Replace']]).then((v) => v || 'keep');
        }
        c = await j.batch.dup;
      }
      if (j.state === 'cancel') throw new Error('Cancelled');
      if (c === 'skip') { j.state = 'cancel'; throw new Error('Skipped'); }
      if (c === 'replace') { j.replaceId = ex.id; j.name = j.file.name; (U.live[pid] || (U.live[pid] = new Set())).add(j.name); }
      else j.name = uniq(j.file.name, pid);
    }
    const id = await upload(j, pid);
    if (j.replaceId && N[j.replaceId]) {
      N[j.replaceId].size = j.file.size;
      N[j.replaceId].modified = new Date().toISOString();
      delete N[j.replaceId].thumb;
      if (S.sel === j.replaceId) S.shown = null;
    } else {
      N[id] = { id, name: j.name, folder: false, mime: j.file.type, size: j.file.size, modified: new Date().toISOString(), vis: j.vis, parent: pid, kids: null, open: false };
      N[pid].kids.push(id);
    }
    sortKids(pid);
    if (j.vis !== 'public' && !j.replaceId) U.priv.add(pid);
    j.state = 'done';
    markDirty();
  } catch (e) {
    if (j.state !== 'cancel') { j.state = 'err'; j.err = (e && e.message) || String(e); }
  }
  j.xhr = null;
  if (j.pid && j.name && U.live[j.pid]) U.live[j.pid].delete(j.name);
  U.active--;
  U.jobs = U.jobs.filter((x) => x.state !== 'cancel');
  draw();
  softRender();
  pump();
}

function pump() {
  while (U.active < 3) {
    const j = U.jobs.find((x) => x.state === 'wait');
    if (!j) break;
    run(j);
  }
  if (!pending() && U.priv.size && S.v >= 4) {
    const ids = Array.from(U.priv).slice(0, 50);
    U.priv.clear();
    api('audit', { ids }).then((r) => driveOff(r.closed)).catch(() => {});
  }
  if (!pending() && U.jobs.some((j) => j.state === 'done')) queueSnap();
  if (!pending() && U.jobs.length && !U.jobs.some((j) => j.state === 'err')) {
    clearTimeout(U.auto);
    U.auto = setTimeout(() => { if (!pending()) clearJobs(); }, 4000);
  }
}

function clearJobs() {
  U.jobs = [];
  U.names = {};
  draw();
}

function cancelAll() {
  U.jobs.forEach((j) => {
    if (j.state === 'run') { j.state = 'cancel'; if (j.xhr) j.xhr.abort(); }
  });
  U.jobs = U.jobs.filter((j) => j.state !== 'wait');
  draw();
}

function retryFailed() {
  U.jobs.forEach((j) => { if (j.state === 'err') { j.state = 'wait'; j.err = null; } });
  draw();
  pump();
}

function draw() {
  if (U.raf) return;
  U.raf = requestAnimationFrame(() => {
    U.raf = 0;
    const P = $('ups');
    P.textContent = '';
    if (!U.jobs.length) return;
    const total = U.jobs.length;
    const done = U.jobs.filter((j) => j.state === 'done').length;
    const errs = U.jobs.filter((j) => j.state === 'err');
    const busy = pending();
    const bytes = U.jobs.reduce((a, j) => a + j.file.size, 0);
    const sent = U.jobs.reduce((a, j) => a + (j.state === 'done' ? j.file.size : j.sent || 0), 0);
    const box = el('div', 'up');
    box.append(el('div', 'uh', busy ? 'Uploading ' + done + ' of ' + total : done + ' of ' + total + ' uploaded'));
    const sub = [];
    if (bytes) sub.push(size(sent) + ' of ' + size(bytes));
    if (errs.length) sub.push(errs.length + ' failed');
    const sm = el('small', errs.length ? 'e' : '');
    sm.append(mb(sub));
    box.append(sm);
    const track = el('div', 'track');
    const fill = el('div', 'fill');
    fill.style.width = (bytes ? (sent / bytes) * 100 : total ? (done / total) * 100 : 0) + '%';
    track.append(fill);
    box.append(track);
    const bs = el('div', 'ub');
    if (busy) bs.append(btn('Cancel', cancelAll));
    if (!busy && errs.length) bs.append(btn('Retry failed', retryFailed));
    if (!busy) bs.append(btn('Dismiss', clearJobs));
    box.append(bs);
    P.append(box);
    const list = el('div', 'ul');
    const show = U.jobs.filter((j) => j.state === 'run').concat(errs);
    show.slice(0, 6).forEach((j) => {
      const r = el('div', 'ur' + (j.state === 'err' ? ' err' : ''));
      r.append(el('span', '', (j.path.length ? j.path.join('/') + '/' : '') + (j.name || j.file.name)));
      r.append(el('small', '', j.state === 'err' ? j.err : j.file.size ? Math.floor(((j.sent || 0) / j.file.size) * 100) + '%' : ''));
      list.append(r);
    });
    if (show.length > 6) list.append(el('div', 'ur', '+ ' + (show.length - 6) + ' more'));
    if (show.length) P.append(list);
  });
}

function addFiles(list, dirs, target) {
  if (!S.admin) { toast('Unlock first'); return; }
  if (!N[target] || !N[target].folder) target = ROOT;
  const vis = $('vis').value;
  const memo = {};
  const batchInfo = { dup: null, n: 0 };
  let skipped = 0;
  let added = 0;
  list.forEach((x) => {
    if (JUNK.test(x.file.name)) { skipped++; return; }
    U.jobs.push({ file: x.file, path: x.path, target, vis, memo, batch: batchInfo, sent: 0, state: 'wait', url: null, name: null });
    added++;
    batchInfo.n = added;
  });
  let chain = Promise.resolve();
  (dirs || []).forEach((p) => { chain = chain.then(() => ensureDir(target, p, vis, memo)).then(softRender, () => {}); });
  if (!added && !(dirs || []).length) { toast(skipped ? 'Only system files, nothing uploaded' : 'Nothing to upload'); return; }
  if (skipped) toast('Skipped ' + skipped + ' system file' + (skipped > 1 ? 's' : ''));
  N[target].open = true;
  clearTimeout(U.auto);
  draw();
  pump();
}

function readAll(reader) {
  return new Promise((res) => {
    const out = [];
    (function more() {
      reader.readEntries((b) => { if (!b.length) res(out); else { out.push.apply(out, b); more(); } }, () => res(out));
    })();
  });
}

async function crawl(entry, path, files, dirs) {
  if (entry.isFile) {
    try { files.push({ file: await new Promise((res, rej) => entry.file(res, rej)), path }); } catch (e) {}
    return;
  }
  if (!entry.isDirectory) return;
  const here = path.concat(entry.name);
  dirs.push(here);
  const kids = await readAll(entry.createReader());
  for (const k of kids) await crawl(k, here, files, dirs);
}

async function fromDrop(dt, target) {
  const entries = [];
  const files = [];
  const items = dt.items ? Array.from(dt.items) : [];
  items.forEach((it) => {
    if (it.kind !== 'file') return;
    const en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
    if (en) entries.push(en);
    else { const f = it.getAsFile(); if (f) files.push({ file: f, path: [] }); }
  });
  if (!items.length) Array.from(dt.files || []).forEach((f) => files.push({ file: f, path: [] }));
  const dirs = [];
  if (entries.some((e) => e.isDirectory)) toast('Reading folder');
  for (const en of entries) await crawl(en, [], files, dirs);
  addFiles(files, dirs, target);
}

function rowDir(e) {
  const row = e.target && e.target.closest ? e.target.closest('.row') : null;
  const n = row ? N[row.dataset.id] : null;
  return { row, dir: n ? (n.folder ? n.id : n.parent) : curDir() };
}

async function unlock() {
  const p = await ask('Unlock', { type: 'password', ok: 'Unlock' });
  if (!p) return;
  ss.set('dump_pw', p);
  if (AS) { location.href = location.pathname + location.hash; return; }
  await init();
  if (!S.admin) toast('Wrong password');
}
$('lock').onclick = async () => {
  if (S.admin) {
    if (pending()) { toast('Wait for uploads to finish or cancel them'); return; }
    ss.del('dump_pw');
    dropKey();
    S.tok = null;
    clearJobs();
    history.replaceState(null, '', location.pathname);
    await init();
  }
};
$('vis').addEventListener('change', () => fit($('vis')));
document.querySelectorAll('#lm .pmenu button').forEach((b) => { b.onclick = () => setLm(b.dataset.m); });
$('vexit').onclick = (e) => { e.preventDefault(); location.href = location.pathname + location.hash; };
fit($('vis'));
$('theme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('pref-theme', t); } catch (e) {}
};
$('pick').onclick = () => $('file').click();
$('file').onchange = (e) => { addFiles(Array.from(e.target.files).map((f) => ({ file: f, path: [] })), [], curDir()); e.target.value = ''; };
if ('webkitdirectory' in $('dir')) $('pickd').onclick = () => $('dir').click();
else $('pickd').hidden = true;
$('dir').onchange = (e) => {
  const fs = Array.from(e.target.files);
  if (!fs.length) toast('That folder is empty');
  else addFiles(fs.map((f) => ({ file: f, path: (f.webkitRelativePath || '').split('/').slice(0, -1) })), [], curDir());
  e.target.value = '';
};
$('mk').onclick = mkdir;
$('q').oninput = (e) => { S.q = e.target.value.trim(); S.found = null; S.searching = false; S.multi.clear(); render(); };
$('mvno').onclick = () => $('mv').close();
$('shno').onclick = () => $('sh').close();
$('expo').onclick = openExposed;
$('fromurl').onclick = saveUrl;
document.addEventListener('click', (e) => { document.querySelectorAll('details.pop[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
document.addEventListener('paste', (e) => {
  if (!S.admin || $('dlg').open) return;
  const cd = e.clipboardData;
  if (!cd || !Array.from(cd.items || []).some((i) => i.kind === 'file')) return;
  if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  fromDrop(cd, curDir());
});
document.addEventListener('keydown', (e) => {
  if ($('dlg').open || $('mv').open || $('ch').open || $('sh').open) return;
  const inQ = document.activeElement === $('q');
  if (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !inQ) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/' && !inQ) { e.preventDefault(); $('q').focus(); return; }
  if (e.key === 'Enter' && inQ) {
    e.preventDefault();
    if (!S.admin && $('q').value.trim().toLowerCase() === 'sudo') { $('q').value = ''; S.q = ''; render(); $('q').blur(); unlock(); return; }
    searchAll();
    return;
  }
  if (e.key === 'Escape' && inQ) { $('q').value = ''; S.q = ''; S.found = null; S.searching = false; S.multi.clear(); $('q').blur(); render(); return; }
  if (e.key === 'Escape' && S.multi.size) { S.multi.clear(); render(); return; }
  const i = S.rows.indexOf(S.sel);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!S.rows.length) return;
    e.preventDefault();
    const j = e.key === 'ArrowDown' ? Math.min(S.rows.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
    S.multi.clear();
    S.anchor = S.rows[j];
    pick(S.rows[j], false);
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inQ && !S.view && !S.multi.size && N[S.sel] && S.sel !== ROOT) {
    const n = N[S.sel];
    if (!n.folder) {
      const sib = ((N[n.parent] && N[n.parent].kids) || []).filter((k) => N[k] && !N[k].folder);
      const to = sib[sib.indexOf(n.id) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (to) { e.preventDefault(); pick(to, false); }
    } else if (e.key === 'ArrowLeft') {
      if (n.open) { n.open = false; render(); } else pick(n.parent, false);
    } else if (!n.open) {
      pick(n.id, false);
    }
  }
});
let depth = 0;
let hot = null;
const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
const cool = () => { if (hot) hot.classList.remove('drop'); hot = null; };
window.addEventListener('dragenter', (e) => { if (hasFiles(e) && S.admin) { depth++; $('drop').classList.add('on'); } });
window.addEventListener('dragleave', () => { if (S.drag) return; if (--depth <= 0) { depth = 0; $('drop').classList.remove('on'); cool(); } });
function moveTarget(e) {
  const row = e.target && e.target.closest ? e.target.closest('.row') : null;
  const n = row ? N[row.dataset.id] : null;
  if (n) return { row: n.folder ? row : null, to: n.folder ? n.id : n.parent };
  return { row: null, to: e.target && e.target.closest && e.target.closest('#tree') ? ROOT : null };
}
window.addEventListener('dragover', (e) => {
  if (S.drag) {
    const t = moveTarget(e);
    if (t.to) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
    if (t.row !== hot) { cool(); hot = t.row; if (hot) hot.classList.add('drop'); }
    return;
  }
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (!S.admin) return;
  const t = rowDir(e);
  if (t.row !== hot) { cool(); hot = t.row; if (hot) hot.classList.add('drop'); }
  $('drop').textContent = 'Drop to upload to ' + S.rootName + '/' + pathOf(t.dir).map((x) => x + '/').join('');
});
window.addEventListener('drop', (e) => {
  if (S.drag) {
    e.preventDefault();
    const t = moveTarget(e);
    const ids = S.drag;
    S.drag = null;
    cool();
    if (t.to) moveItems(ids, t.to);
    return;
  }
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  $('drop').classList.remove('on');
  const t = rowDir(e);
  cool();
  if (!S.admin) { toast('Unlock first'); return; }
  fromDrop(e.dataTransfer, t.dir);
});
window.addEventListener('beforeunload', (e) => { if (pending()) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('hashchange', () => {
  if (document.body.classList.contains('viewer')) { init(); return; }
  if (guest()) {
    const { tok, cur } = vparse();
    const id = cur || (ROOT === '~' ? S.sel : ROOT);
    if (tok === V.token && N[id]) pick(id, false);
    else init();
    return;
  }
  const id = location.hash.slice(1) || ROOT;
  if (N[id]) pick(id, false);
  else if (pending()) toast('Finish or cancel uploads first');
  else init();
});
init();
