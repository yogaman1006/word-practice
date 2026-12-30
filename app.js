{
// Words, listening lines, the list of recordings and answers come from store.js.
// They are separate so that adding or fixing a word can never touch an answer.
const ROUND = 10;
const GAP_DAYS = [0, 1, 7, 27, 60]; // days until a word is asked again, by level
const LEARNED = GAP_DAYS.length - 1; // a word at this level has left the practice. It takes that many right answers in a row, each on or after its due day
const SETS = [['all', '全部'], ['talk', '聊天'], ['toefl', '托福'], ['gre', 'GRE']];
const $ = id => document.getElementById(id);
const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter(k => k != null)); return n; };
const btn = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
const day = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const shortDay = s => { const [, m, d] = s.split('-'); return +m + '/' + +d; };
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const str = v => typeof v === 'string' ? v.trim() : '';

let words = new Map(), saved = new Map(), unsaved = new Map();
let gotWords = false, gotProgress = false, started = false, round = null, atEnd = false;
let set = 'all';
try { const s = localStorage.getItem('set'); if (SETS.some(x => x[0] === s)) set = s; } catch {}
const mine = () => [...words.values()].filter(w => set === 'all' || w.set === set); // in the order of words.json: group by group
const progress = id => unsaved.get(id) || saved.get(id) || null;

const learned = id => progress(id)?.level >= LEARNED;
const active = () => mine().filter(w => !learned(w.id));

// "He [jumped] in." -> before, the form used in the sentence, after
const plain = s => s.replace(/[\[\]]/g, '');
const split = s => { const m = /^([\s\S]*?)\[([^\]]+)\]([\s\S]*)$/.exec(s); return m ? { a: m[1], w: m[2], b: m[3] } : null; };
const sentence = (w, cls) => { const s = split(w.sentence); return s ? el('p', cls, s.a, el('mark', '', s.w), s.b) : el('p', cls, w.sentence); };
const from = w => w.sentence ? el('p', 'from', w.sentence_from === 'talk' ? '句子來自你跟 Claude 的對話' : '句子是 Claude 寫的例句') : null;

// ---- choosing words ----
const isDue = id => { const p = progress(id); return p && p.level < LEARNED && p.due <= day(); };
const fresh = () => mine().filter(w => !progress(w.id));
const waiting = () => mine().filter(w => isDue(w.id)).sort((a, b) => progress(a.id).due.localeCompare(progress(b.id).due)).concat(fresh());
// Words that are due come first. New ones come a whole group at a time, so related words are learned together.
function choose() {
  const pick = mine().filter(w => isDue(w.id)).sort((a, b) => progress(a.id).due.localeCompare(progress(b.id).due)).slice(0, ROUND);
  for (const w of fresh()) {
    if (pick.length === ROUND || (pick.length >= 5 && w.group !== pick.at(-1).group)) break;
    pick.push(w);
  }
  return pick;
}
// due words, then new ones, and in both parts related words next to each other
const inOrder = pick => { const all = mine().filter(w => pick.includes(w)); return [...all.filter(w => progress(w.id)), ...all.filter(w => !progress(w.id))]; };
const ALL_LEARNED = '這一組的字你都記熟了。想再練，可以到單字表放回來。';
function newRound() {
  let pick = choose();
  if (!pick.length) pick = shuffle(active()).sort((a, b) => progress(a.id).level - progress(b.id).level).slice(0, ROUND); // extra practice
  if (!pick.length) { hush(); atEnd = false; round = null; return message(ALL_LEARNED); }
  round = { queue: inOrder(pick).map(w => w.id), groups: [...new Set(inOrder(pick).map(w => w.group))], total: pick.length, done: 0, asked: 0, missed: new Set() };
  atEnd = false;
  pick.forEach(w => fetchClips(reading(w)));
  ask();
}
const meanings = w => w.zh.split(/[、；，,;（）()]/).map(s => s.trim()).filter(Boolean);
function options(w) {
  const own = new Set(meanings(w)), said = plain(w.sentence).toLowerCase();
  // no second right answer: skip words that mean the same, and other words that are in the sentence itself
  const rest = shuffle([...words.values()].filter(o => o.id !== w.id && !meanings(o).some(m => own.has(m)) && !w.near.includes(o.id) && !o.near.includes(w.id) && !said.includes(o.word.toLowerCase())));
  const rank = o => (o.group === w.group ? 0 : 2) + (o.pos === w.pos ? 0 : 1); // from the same group first: telling related words apart is the point
  const wrong = [];
  for (const o of rest.sort((a, b) => rank(a) - rank(b))) { // nor two wrong ones that mean the same
    if (wrong.length === 3) break;
    if (meanings(o).some(m => own.has(m))) continue;
    meanings(o).forEach(m => own.add(m)); wrong.push(o);
  }
  return shuffle([w, ...wrong]);
}

// ---- practice ----
// The buttons that get pressed most sit in one row at the bottom of the screen, the main one on the right, under the thumb.
const bar = (view, ...kids) => $('bar-' + view).replaceChildren(...kids);
const main = b => { b.classList.add('main'); return b; };
// A question fits on one screen: a bit smaller on a small phone, smaller still for a long one, until nothing has to be scrolled.
let size = 1;
function fit(more) { // more: something was added to the same question, so it never gets bigger
  const root = document.documentElement, put = k => { size = k; root.style.setProperty('--k', k); };
  const start = Math.max(0.68, Math.min(1, innerHeight / 780));
  put(more ? Math.min(size, start) : start);
  root.classList.remove('tight');
  if (atEnd && !$('practice').hidden || ear?.end && !$('ear').hidden || !$('list').hidden) return; // results and the list may scroll
  while (root.scrollHeight > innerHeight && size > 0.6) put(size - 0.04);
  if (root.scrollHeight > innerHeight) root.classList.add('tight'); // the smallest phones
}
addEventListener('resize', () => fit());
document.fonts?.ready.then(() => fit(true));
// one long word fills the width, but never runs over it
const title = w => { const h = el('h1', 'word', w.word); h.lang = 'en'; h.style.setProperty('--n', Math.max(...w.word.split(/[ -]/).map(x => x.length))); return h; };
const ASK = { listen: '聽句子，裡面的單字是什麼意思？', fill: '空格要填哪個字？', read: '這個字是什麼意思？' };
const asking = (w, kind) => el('p', 'ask', el('b', '', w.group), ASK[kind]);
const meter = (r = round, unit = '個', side = picker()) => {
  const line = el('b'); line.style.width = (r.total ? r.done / r.total * 100 : 0) + '%';
  return el('div', 'meter', el('i', '', line), el('span', '', `還有 ${r.total - r.done} ${unit}`), side);
};
// Which kind of question: read the word, hear the sentence, or fill the gap.
function kindFor(w) {
  const p = progress(w.id), level = p ? p.level : 0;
  if (hasVoice() && split(w.sentence) && (level % 2 === 1 || (!p && w.set === 'talk' && round.asked % 2 === 1))) return 'listen';
  return level >= 2 && split(w.sentence) ? 'fill' : 'read';
}
function ask() {
  hush();
  while (round.queue.length && (!words.has(round.queue[0]) || learned(round.queue[0]))) { round.queue.shift(); round.done++; }
  if (!round.queue.length) return finish();
  const w = words.get(round.queue[0]);
  const kind = kindFor(w);
  round.asked++;
  draw(w, kind);
}
function draw(w, kind, note = '') {
  $('top').className = kind === 'listen' ? 'wrap mid' : 'wrap'; // nothing to read yet: the question stands in the middle
  const fill = kind === 'fill', s = split(w.sentence), top = $('top');
  const say = el('p', 'note', note);
  say.id = 'note'; say.setAttribute('role', 'status');
  const unknown = btn('', '不知道', () => answer(w, null, kind));
  if (kind === 'listen') {
    const lines = () => [saying(w)], broken = () => { if (round.queue[0] === w.id && $('hear')) draw(w, 'read', '現在播不出聲音，先看文字。'); };
    const hear = main(sound('播放', lines, 1, broken)); hear.id = 'hear';
    top.replaceChildren(meter(), asking(w, kind), btn('plain', '現在不方便聽，改看文字', () => { hush(); draw(w, 'read'); }), say);
    bar('practice', unknown, sound('慢速', lines, SLOW, broken), hear);
  } else if (fill) {
    top.replaceChildren(meter(), asking(w, kind), el('p', 'say big', s.a, el('span', 'gap', '\u00a0'), s.b), el('p', 'hint', w.zh), say);
    bar('practice', unknown);
  } else {
    top.replaceChildren(meter(), asking(w, kind), title(w), w.sentence ? sentence(w, 'say') : '', say);
    bar('practice', unknown, sound('慢速', () => reading(w), SLOW), sound('聽', () => reading(w)));
  }
  $('answers').replaceChildren(...options(w).map(o => { const b = btn('opt' + (fill ? ' en' : ''), fill ? o.word : o.zh, () => answer(w, o, kind)); b.dataset.id = o.id; return b; }));
  fit(); scrollTo(0, 0);
  if (kind === 'listen' && heard) $('hear').click(); // they have already used sound on this visit
}
function answer(w, picked, kind) {
  const fill = kind === 'fill';
  hush();
  const good = picked === w || picked?.id === w.id;
  const box = $('answers');
  record(w.id, good);
  round.queue.shift();
  if (good) round.done++;
  else { round.missed.add(w.id); round.queue.splice(Math.min(3, round.queue.length), 0, w.id); }
  $('top').querySelector('.meter').replaceWith(meter());
  $('top').className = 'wrap';
  if (kind === 'listen') $('top').querySelector('.plain').replaceWith(title(w), sentence(w, 'say'));
  if (fill) { const g = $('top').querySelector('.gap'); g.replaceWith(el('mark', '', split(w.sentence).w)); }
  for (const b of [...box.children]) {
    const right = b.dataset.id === w.id, chosen = picked && b.dataset.id === picked.id;
    if (!right && !chosen) { b.remove(); continue; }
    b.disabled = true;
    b.classList.add(right ? 'right' : 'wrong');
    b.append(el('small', '', right ? (good ? '答對了' : '正確答案') : '你選的'));
  }
  const tell = el('div', 'tell', fill ? null : el('p', 'en', w.en), fill ? el('p', 'en', w.word + ': ' + w.en) : null, from(w), learned(w.id) ? el('p', '', '這個字你記熟了，以後不會再考。') : null);
  tell.setAttribute('role', 'status');
  const next = main(btn('', round.queue.length ? '下一個' : '看結果', ask));
  box.append(tell);
  bar('practice', sound('慢速', () => reading(w), SLOW), sound('聽', () => reading(w)), next);
  fit(true);
  next.focus({ preventScroll: true });
}
function finish() {
  $('top').className = 'wrap';
  atEnd = true;
  const left = waiting().length, missed = [...round.missed].map(id => words.get(id)).filter(Boolean);
  hush();
  $('top').replaceChildren(el('div', 'meter end', picker()),
    el('h1', '', left ? '這輪練完了' : '今天該練的都練完了'),
    el('p', 'sub', `這輪的分類：${round.groups.join('、')}`),
    el('p', 'sub', `${round.total} 個字裡，第一次就答對 ${round.total - missed.length} 個。`),
    el('p', 'sub', left ? `還有 ${left} 個字可以練。` : active().length ? nextTime() : ALL_LEARNED));
  const ul = el('ul', 'miss', ...missed.map(w => { const b = el('strong', '', w.word); b.lang = 'en'; return el('li', '', b, w.zh); }));
  $('answers').replaceChildren(...(missed.length ? [el('h2', '', '這輪答錯過的字'), ul] : []));
  fit();
  bar('practice', ...(active().length ? [main(btn('', left ? `再練 ${choose().length} 個` : '還想練，再來一輪', newRound))] : []));
}
function nextTime() {
  const dues = active().map(w => progress(w.id)?.due).filter(d => d && d > day()).sort();
  return dues.length ? `下次要複習的是 ${shortDay(dues[0])}，有 ${dues.filter(d => d === dues[0]).length} 個字。` : '';
}

// ---- saving ----
const chain = new Map();
function record(id, good) {
  const p = progress(id) || { level: 0, due: day(), right: 0, wrong: 0 };
  const early = p.due > day(); // extra practice before the day it is due does not move it further away
  const level = !good ? 0 : early ? p.level : Math.min(p.level + 1, LEARNED);
  unsaved.set(id, { level, due: good && early ? p.due : day(GAP_DAYS[level]), right: p.right + (good ? 1 : 0), wrong: p.wrong + (good ? 0 : 1), last: new Date().toISOString() });
  store(id);
}
function store(id) {
  const run = async () => {
    const body = unsaved.get(id);
    if (!body) return;
    const put = () => site.db.doc('progress/' + id).set(body);
    try {
      try { await put(); } catch (e) { if (e?.code !== 'unavailable') throw e; await new Promise(r => setTimeout(r, 700 + Math.random() * 600)); await put(); }
      saved.set(id, body);
      if (unsaved.get(id) === body) unsaved.delete(id);
      failed.delete(id);
    } catch (e) { console.error('progress not saved', id, e?.code || e); failed.add(id); }
    warn();
  };
  const job = (chain.get(id) || Promise.resolve()).then(run);
  chain.set(id, job);
}
const failed = new Set();
function warn(text) {
  $('warn').hidden = !failed.size && !text;
  $('retry').hidden = !failed.size;
  $('warntext').textContent = text || `有 ${failed.size} 個字的進度存不進這支手機`;
}
$('retry').onclick = () => { for (const id of [...failed]) store(id); };

// ---- word list ----
const openGroups = new Set();
function drawList() {
  const all = mine(), known = all.filter(w => learned(w.id)), from2 = w => set === 'all' && w.set !== 'talk' ? el('small', '', SETS.find(x => x[0] === w.set)[1]) : null;
  const row = (w, state) => {
    const name = el('strong', '', w.word); name.lang = 'en';
    return el('li', '', el('div', 'top', el('div', '', name, from2(w)), state), el('p', 'zh', w.zh), el('p', 'en', w.en), w.sentence ? sentence(w, 'en') : null, from(w), sounds(() => reading(w)));
  };
  $('count').textContent = `${all.length} 個字`;
  $('listset').replaceChildren(picker());
  $('known').hidden = !known.length;
  $('knowncount').textContent = `已經記熟：${known.length} 個`;
  $('knownrows').replaceChildren(...known.map(w => { const b = btn('back', '放回練習', () => putBack(w.id)); b.setAttribute('aria-label', `把 ${w.word} 放回練習`); return row(w, b); }));
  const groups = new Map();
  for (const w of all) if (!learned(w.id)) groups.set(w.group, [...(groups.get(w.group) || []), w]);
  $('rows').replaceChildren(...[...groups].map(([name, list]) => {
    const box = el('details', 'group', el('summary', '', el('strong', '', name), el('span', '', `${list.length} 個字`)));
    const fill = () => { if (box.open && !box.querySelector('ul')) box.append(el('ul', '', ...list.map(w => {
      const p = progress(w.id);
      return row(w, el('span', '', !p ? '還沒練' : p.due <= day() ? '今天要練' : `${shortDay(p.due)} 再練`));
    }))); };
    box.open = openGroups.has(name); fill();
    box.ontoggle = () => { if (box.open) openGroups.add(name); else openGroups.delete(name); fill(); };
    return box;
  }));
}
function putBack(id) { // the count towards learned starts again; how often it was right or wrong is kept
  hush();
  unsaved.set(id, { ...progress(id), level: 0, due: day() });
  store(id);
  drawList();
  $('knowncount').focus({ preventScroll: true });
}
const VIEWS = ['practice', 'ear', 'list'];
function show(view) {
  hush();
  for (const v of VIEWS) {
    $(v).hidden = v !== view;
    if (v !== 'list') $('bar-' + v).hidden = v !== view;
    if (v === view) $('tab-' + v).setAttribute('aria-current', 'page'); else $('tab-' + v).removeAttribute('aria-current');
  }
  if (view === 'list') drawList(); else if (view === 'ear') openEar(); else if (atEnd) finish(); else if (started && !round && active().length) newRound();
  fit(); scrollTo(0, 0);
}
for (const v of VIEWS) $('tab-' + v).onclick = () => show(v);

// ---- choosing a set ----
function picker() { // which words to practise. Seldom changed, so it stays small and at the top
  const s = el('select', '', ...SETS.map(([id, name]) => { const o = el('option', '', name); o.value = id; o.selected = id === set; return o; }));
  s.setAttribute('aria-label', '要練哪一組'); s.onchange = () => pickSet(s.value);
  return el('div', 'pick', s);
}
function pickSet(id) {
  if (id === set) return;
  set = id;
  try { localStorage.setItem('set', id); } catch {}
  if (!started) return;
  if (mine().length) newRound(); else { hush(); atEnd = false; round = null; message('這一組還沒有單字。'); }
  if (!$('list').hidden) drawList();
}

// ---- sound: the recordings, and the phone's own English voice where one is missing ----
let heard = false, current = null, keep = [], tape = { voice: '', clips: {} };
const phone = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
const hasVoice = () => phone() || Object.keys(tape.clips).length > 0;
document.body.toggleAttribute('data-voice', hasVoice());
const saying = w => ({ text: plain(w.sentence), clip: 's/' + w.id });
const reading = w => [{ text: w.word, clip: 'w/' + w.id }, saying(w)].filter(x => x.text);
const ICON = { play: 'M3 6v6h3l5 4V2L6 6zM13.5 5.5a5 5 0 0 1 0 7', stop: 'M4 4h10v10H4z' };
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 18 18'); svg.setAttribute('aria-hidden', 'true');
  for (const [k, v] of Object.entries({ d: ICON[name], fill: name === 'stop' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })) path.setAttribute(k, v);
  svg.append(path); return svg;
}
function sound(text, lines, rate = 1, broken, done) {
  const b = btn('voice', '', () => press(b, lines(), rate, broken, done));
  b.dataset.label = text; face(b, false); return b;
}
const sounds = (lines, label = '聽', cls = '', broken) => el('div', 'snd ' + cls, sound(label, lines, 1, broken), sound('慢速', lines, SLOW, broken));
const SLOW = 0.7;
const face = (b, on) => b.replaceChildren(icon(on ? 'stop' : 'play'), on ? '停止' : b.dataset.label);
function hush() {
  if (!current) return;
  face(current.b, false); current = null;
  stopClip();
  if (phone()) speechSynthesis.cancel();
}
const tellNote = t => { const n = document.querySelector('section:not([hidden]) .note'); if (n) n.textContent = t; };
async function press(b, lines, rate, broken, done) {
  if (current?.b === b) return hush();
  hush();
  const me = current = { b };
  face(b, true); tellNote('');
  let code = '';
  try { await speak(lines, rate, () => current === me); heard = true; } catch (e) { code = e?.code || 'unavailable'; }
  if (current !== me) return; // something newer is playing, or the question changed
  current = null; face(b, false);
  if (!code) return done?.();
  if (code === 'stopped') return;
  if (broken) broken(); else tellNote('現在播不出聲音。');
}
// Say these lines, each { text, clip }, one after the other. Rejects with { code }. Only one thing speaks at a time.
async function speak(lines, rate, still) {
  const urls = lines.map(clipUrl);
  if (urls.every(Boolean)) {
    try {
      for (const [i, url] of urls.entries()) {
        if (i) await new Promise(r => setTimeout(r, 350));
        if (!still()) return;
        await playClip(url, rate);
      }
      return;
    } catch (e) { if (e?.code === 'stopped' || !still()) throw e; console.warn('recording', e?.code || e); }
  }
  return phoneSays(lines, rate);
}
// recordings: audio/index.json says which text each one speaks. A changed sentence does not match, so the old recording is not used.
const player = new Audio(), blobs = new Map(); // one player for everything: an iPhone lets it start by itself once a tap has started it
const mark = t => { let h = 0; for (const c of t) h = (h * 31 + c.codePointAt(0)) >>> 0; return h.toString(36); };
const clipUrl = x => tape.clips[x.clip] === x.text ? `audio/${x.clip}.mp3?v=${mark(tape.voice + x.text)}` : null;
function fetchClips(lines) { // ahead of time, so they start at once, and sw.js keeps them for offline
  for (const url of lines.map(clipUrl)) {
    if (!url || blobs.has(url)) continue;
    blobs.set(url, null);
    fetch(url).then(async r => { if (!r.ok) throw r.status; blobs.set(url, URL.createObjectURL(await r.blob())); }).catch(() => blobs.delete(url));
  }
}
let stopClip = () => {};
function playClip(url, rate) {
  return new Promise((resolve, reject) => {
    let over = false;
    const end = (f, v) => { if (over) return; over = true; clearTimeout(late); player.onended = player.onerror = player.onpause = player.onplaying = null; f(v); };
    stopClip = () => { if (over) return; end(reject, { code: 'stopped' }); player.pause(); };
    const late = setTimeout(() => { end(reject, { code: 'unavailable' }); player.pause(); }, 6000);
    player.src = blobs.get(url) || url;
    player.defaultPlaybackRate = player.playbackRate = rate;
    player.onplaying = () => clearTimeout(late);
    player.onended = () => end(resolve);
    player.onerror = () => end(reject, { code: 'unavailable' });
    player.onpause = () => { if (player.paused && !player.ended) end(reject, { code: 'stopped' }); };
    player.play().catch(e => end(reject, { code: e?.name === 'AbortError' ? 'stopped' : 'unavailable' }));
  });
}
function phoneSays(lines, rate) {
  return new Promise((resolve, reject) => {
    if (!phone()) return reject({ code: 'unavailable' });
    speechSynthesis.cancel();
    const late = setTimeout(() => { speechSynthesis.cancel(); reject({ code: 'unavailable' }); }, 5000); // some browsers stay silent without an error
    const woman = (speechSynthesis.getVoices?.() || []).find(v => /^en[-_]US/.test(v.lang) && /^(Samantha|Nicky|Ava|Allison|Microsoft (Aria|Jenny))/.test(v.name));
    keep = lines.map(({ text }, i) => { // kept, or some browsers drop them before the end event
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = rate;
      if (woman) u.voice = woman;
      u.onstart = () => clearTimeout(late);
      u.onerror = e => { clearTimeout(late); reject({ code: /cancel|interrupt/.test(e.error) ? 'stopped' : 'unavailable' }); };
      if (i === lines.length - 1) u.onend = () => { clearTimeout(late); resolve(); };
      return u;
    });
    keep.forEach(u => speechSynthesis.speak(u));
  });
}
addEventListener('pagehide', hush);
document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); });

// ---- listening: hear a line at film speed, pick what was said, see what was missed ----
const EAR_ROUND = 7; // about 3 minutes
const BACK = [1, 7, 27]; // a missed line returns after these days, and is finished after three right answers on its day
let lines = new Map(), ears = {}, gotLines = false, ear = null;
const spoken = l => ({ text: plain(l.text), clip: 'l/' + l.id });
const earDue = l => { const p = ears[l.id]; return p && p.step < BACK.length && p.due <= day(); };
const earWaiting = () => { const all = [...lines.values()]; return [...all.filter(earDue), ...all.filter(l => !ears[l.id])]; };
const marked = l => { const s = split(l.text), p = el('p', 'say big', s.a, el('mark', '', s.w), s.b); p.lang = 'en'; return p; };
const openEar = () => { if (!ear || ear.end || !ear.queue.length) startEar(); else drawLine(lines.get(ear.queue[0])); };
function startEar() {
  if (!lines.size) { $('stage').replaceChildren(el('h1', '', '聽力抓漏'), el('p', 'sub', gotLines ? '現在讀不到句子，連上網路再打開一次。' : '正在讀取…')); bar('ear'); return $('controls').replaceChildren(); }
  if (!hasVoice()) { $('stage').replaceChildren(el('h1', '', '聽力抓漏'), el('p', 'sub', '這裡播不出聲音，所以沒辦法練聽力。單字練習還是可以用。')); bar('ear'); return $('controls').replaceChildren(); }
  const pick = earWaiting().slice(0, EAR_ROUND);
  if (!pick.length) pick.push(...shuffle([...lines.values()]).slice(0, EAR_ROUND)); // extra practice
  ear = { queue: pick.map(l => l.id), total: pick.length, done: 0, missed: new Set() };
  fetchClips(pick.map(spoken));
  drawLine(pick[0]);
}
function drawLine(l) {
  hush();
  const box = $('controls'), choices = shuffle([plain(l.text), ...l.wrong]);
  const showChoices = () => { if (box.children.length || ear.queue[0] !== l.id) return;
    box.append(...choices.map(t => { const b = btn('opt en', t, () => answerLine(l, t)); b.lang = 'en'; return b; }));
    $('bar-ear').prepend(btn('', '聽不出來', () => answerLine(l, null))); fit(true); };
  const play = main(sound('播放', () => [spoken(l)], 1, null, () => { play.dataset.label = '再聽一次'; face(play, false); showChoices(); }));
  const say = el('p', 'note'); say.setAttribute('role', 'status');
  $('stage').className = 'wrap mid';
  $('stage').replaceChildren(meter(ear, '句', null), el('p', 'ask', '先聽，再選你聽到哪一句'), el('p', 'sub', '這是電影裡說話的速度。'), say);
  bar('ear', play);
  box.replaceChildren();
  fit(); scrollTo(0, 0);
  if (heard) play.click();
}
function answerLine(l, picked) {
  hush();
  const right = plain(l.text), good = picked === right, box = $('controls');
  recordLine(l.id, good);
  ear.queue.shift();
  if (good) ear.done++; else { ear.missed.add(l.id); ear.queue.push(l.id); } // once more at the end of the round
  $('stage').className = 'wrap';
  $('stage').replaceChildren(meter(ear, '句', null), el('p', 'ask', good ? '聽對了' : '漏聽在畫線的地方'), marked(l), el('p', 'hint', l.zh), el('p', 'note'));
  for (const b of [...box.children]) {
    const yes = b.textContent === right, chosen = picked !== null && b.textContent === picked;
    if (!yes && !chosen) { b.remove(); continue; }
    b.disabled = true; b.classList.add(yes ? 'right' : 'wrong');
    const tag = el('small', '', yes ? (good ? '答對了' : '其實是這句') : '你選的'); tag.lang = 'zh-Hant'; b.append(tag);
  }
  const like = el('b', '', l.like); like.lang = 'en';
  const tell = el('div', 'tell', el('p', 'like', '聽起來像 ', like), el('p', '', l.why));
  tell.setAttribute('role', 'status');
  const fast = sound('原速', () => [spoken(l)], 1);
  const slow = sound('慢速', () => [spoken(l)], SLOW, null, () => setTimeout(() => { if (!current && slow.isConnected) fast.click(); }, 500)); // slow, then at once the real speed
  const next = main(btn('', ear.queue.length ? '下一句' : '看結果', () => { if (ear.queue.length) drawLine(lines.get(ear.queue[0])); else finishEar(); }));
  if (!good) tell.append(el('p', 'from', '先放慢的，再放原速。聽得出來再按下一句。'));
  box.append(tell);
  bar('ear', slow, fast, next);
  fit(true);
  next.focus({ preventScroll: true });
  if (!good) slow.click();
}
function finishEar() {
  hush();
  ear.end = true;
  fit();
  const all = Object.entries(ears).filter(([id]) => lines.has(id)).map(([, p]) => p), first = all.filter(p => p.first).length, left = earWaiting().length;
  const dues = all.filter(p => p.step < BACK.length && p.due > day()).map(p => p.due).sort();
  $('stage').replaceChildren(el('h1', '', '這輪聽完了'),
    el('p', 'sub', `這輪第一次就聽對：${ear.total - ear.missed.size} / ${ear.total} 句`),
    el('p', 'sub', '全部句子第一次就聽對：', el('b', '', `${Math.round(first / all.length * 100)}%`), `（${first} / ${all.length} 句）`),
    dues.length ? el('p', 'sub', `漏聽的句子 ${shortDay(dues[0])} 再考你，有 ${dues.filter(d => d === dues[0]).length} 句。`) : '');
  const missed = [...ear.missed].map(id => lines.get(id)).filter(Boolean);
  $('controls').replaceChildren(...(missed.length ? [el('h2', '', '這輪漏聽的地方'), el('ul', 'miss', ...missed.map(l => { const b = el('strong', '', split(l.text).w); b.lang = 'en'; return el('li', '', b, l.like); }))] : []));
  bar('ear', main(btn('', left ? `再聽 ${Math.min(left, EAR_ROUND)} 句` : '還想聽，再來一輪', () => { startEar(); scrollTo(0, 0); })));
  scrollTo(0, 0);
}
function recordLine(id, good) {
  const p = ears[id], early = p && !earDue({ id }); // only an answer on its day moves a line on
  const step = !p ? (good ? BACK.length : 0) : !good ? 0 : early ? p.step : p.step + 1;
  ears[id] = { step, due: p && good && early ? p.due : step < BACK.length ? day(BACK[step]) : '', first: p ? p.first : good, times: (p?.times || 0) + 1, last: new Date().toISOString() };
  site.db.doc('ears/' + id).set(ears[id]).catch(e => { console.error('listening not saved', id, e); warn('聽力的答案存不進這支手機'); });
}
function readLine(d) {
  const x = d.data() || {}, l = { id: d.id, text: str(x.text), wrong: (Array.isArray(x.wrong) ? x.wrong : []).map(str).filter(Boolean), like: str(x.like), why: str(x.why), zh: str(x.zh) };
  return split(l.text) && l.wrong.length ? l : null;
}

// ---- loading ----
const message = t => { $('top').className = 'wrap'; $('top').replaceChildren(el('div', 'meter end', picker()), el('p', 'sub', t)); $('answers').replaceChildren(); bar('practice'); };
function refresh() {
  if (!gotWords || !gotProgress) return;
  if (!started) {
    if (!words.size) return message('現在讀不到單字，連上網路再打開一次。');
    started = true;
    if (!mine().length) set = 'all';
    if (mine().length) newRound(); else message('這一組還沒有單字。');
  } else if (!round || (!atEnd && !round.done && !round.missed.size && !$('practice').hidden)) { if (mine().length) newRound(); } // nothing answered yet: start from the newest words
  else if (atEnd) finish();
  if (!$('list').hidden) drawList();
}
function readWord(d) {
  const x = d.data() || {}, w = { id: d.id, word: str(x.word), pos: str(x.pos), zh: str(x.zh), en: str(x.en), sentence: str(x.sentence), sentence_from: str(x.sentence_from), added: str(x.added), set: ['toefl', 'gre'].includes(x.set) ? x.set : 'talk', group: str(x.group) || '其他', near: Array.isArray(x.near) ? x.near : [] };
  return w.word && w.zh ? w : null; // a half-written entry is left out, not shown broken
}
function readProgress(d) {
  const x = d.data() || {};
  return { level: Math.max(0, Math.min(LEARNED, Math.floor(+x.level) || 0)), due: /^\d{4}-\d\d-\d\d$/.test(x.due) ? x.due : day(), right: +x.right || 0, wrong: +x.wrong || 0, last: str(x.last) };
}
site.db.collection('words').onSnapshot(s => { words = new Map(s.docs.map(readWord).filter(Boolean).map(w => [w.id, w])); gotWords = true; refresh(); });
site.db.collection('listening').onSnapshot(s => { lines = new Map(s.docs.map(readLine).filter(Boolean).map(l => [l.id, l])); gotLines = true; if (!$('ear').hidden && (!ear || !ear.done && !ear.missed.size)) startEar(); });
site.db.collection('ears').onSnapshot(s => { ears = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); });
site.db.collection('audio/index').onSnapshot(s => {
  const x = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
  tape = { voice: str(x.voice), clips: x.clips && typeof x.clips === 'object' ? x.clips : {} };
  document.body.toggleAttribute('data-voice', hasVoice());
  round?.queue.forEach(id => { if (words.has(id)) fetchClips(reading(words.get(id))); });
});
site.db.collection('progress').onSnapshot(s => { saved = new Map(s.docs.map(d => [d.id, readProgress(d)])); gotProgress = true; refresh(); });
site.start();
navigator.serviceWorker?.register('sw.js').catch(e => console.warn('offline copy', e));
}
