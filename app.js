{
// Words, scenes and answers come from store.js, and only after the owner has signed in.
// They are separate so that adding or fixing a word can never touch an answer.
const ROUND = 10;
const GAP_DAYS = [0, 1, 7, 27, 60]; // days until a word is asked again, by level
const LEARNED = GAP_DAYS.length - 1; // a word at this level has left the practice. It takes that many right answers in a row, each on or after its due day
const SETS = [['talk', '聊天學到的'], ['toefl', '托福'], ['gre', 'GRE']];
const $ = id => document.getElementById(id);
const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter(k => k != null)); return n; };
const btn = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
const day = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const shortDay = s => { const [, m, d] = s.split('-'); return +m + '/' + +d; };
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const str = v => typeof v === 'string' ? v.trim() : '';

let words = new Map(), saved = new Map(), unsaved = new Map();
let gotWords = false, gotProgress = false, started = false, round = null, atEnd = false;
let set = 'talk';
try { const s = localStorage.getItem('set'); if (SETS.some(x => x[0] === s)) set = s; } catch {}
const mine = () => [...words.values()].filter(w => w.set === set);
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
const fresh = () => mine().filter(w => !progress(w.id)).sort((a, b) => b.added.localeCompare(a.added));
const waiting = () => mine().filter(w => isDue(w.id)).sort((a, b) => progress(a.id).due.localeCompare(progress(b.id).due)).concat(fresh());
const ALL_LEARNED = '這一組的字你都記熟了。想再練，可以到單字表放回來。';
function newRound() {
  let pick = waiting().slice(0, ROUND);
  if (!pick.length) pick = shuffle(active()).sort((a, b) => progress(a.id).level - progress(b.id).level).slice(0, ROUND);
  if (!pick.length) { hush(); atEnd = false; round = null; return message(ALL_LEARNED); }
  round = { queue: shuffle(pick).map(w => w.id), total: pick.length, done: 0, asked: 0, missed: new Set() };
  atEnd = false;
  ask();
}
const meanings = w => w.zh.split(/[、；，,;（）()]/).map(s => s.trim()).filter(Boolean);
function options(w) {
  const own = new Set(meanings(w)), said = plain(w.sentence).toLowerCase();
  // no second right answer: skip words that mean the same, and other words that are in the sentence itself
  const rest = shuffle([...words.values()].filter(o => o.id !== w.id && !meanings(o).some(m => own.has(m)) && !said.includes(o.word.toLowerCase())));
  const rank = o => (o.set === w.set ? 0 : 2) + (o.pos === w.pos ? 0 : 1);
  const wrong = [];
  for (const o of rest.sort((a, b) => rank(a) - rank(b))) { // nor two wrong ones that mean the same
    if (wrong.length === 3) break;
    if (meanings(o).some(m => own.has(m))) continue;
    meanings(o).forEach(m => own.add(m)); wrong.push(o);
  }
  return shuffle([w, ...wrong]);
}

// ---- practice ----
const meter = () => {
  const bar = el('b'); bar.style.width = (round.total ? round.done / round.total * 100 : 0) + '%';
  return el('div', 'meter', el('i', '', bar), el('span', '', `還有 ${round.total - round.done} 個`));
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
  const fill = kind === 'fill', s = split(w.sentence), top = $('top');
  const say = el('p', 'note', note);
  say.id = 'note'; say.setAttribute('role', 'status');
  if (kind === 'listen') {
    const hear = sounds(() => [plain(w.sentence)], '播放句子', 'large', () => { if (round.queue[0] === w.id && $('hear')) draw(w, 'read', '現在播不出聲音，先看文字。'); });
    hear.id = 'hear';
    top.replaceChildren(meter(), el('p', 'ask', '聽句子，裡面的單字是什麼意思？'), hear, say);
  } else if (fill) {
    top.replaceChildren(meter(), el('p', 'ask', '空格要填哪個字？'), el('p', 'say big', s.a, el('span', 'gap', '\u00a0'), s.b), el('p', 'hint', w.zh), say);
  } else {
    top.replaceChildren(meter(), el('p', 'ask', '這個字是什麼意思？'), el('h1', 'word', w.word), w.sentence ? sentence(w, 'say') : '', sounds(() => reading(w)), say);
    top.querySelector('h1').lang = 'en';
  }
  const btns = options(w).map(o => { const b = btn('opt' + (fill ? ' en' : ''), fill ? o.word : o.zh, () => answer(w, o, kind)); b.dataset.id = o.id; return b; });
  $('answers').replaceChildren(...btns, btn('plain', '不知道', () => answer(w, null, kind)),
    ...(kind === 'listen' ? [btn('plain', '現在不方便聽，改看文字', () => { hush(); draw(w, 'read'); })] : []));
  scrollTo(0, 0);
  if (kind === 'listen' && heard) $('hear').firstChild.click(); // they have already used sound on this visit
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
  if (kind === 'listen') { $('hear').replaceWith(el('h1', 'word', w.word), sentence(w, 'say')); $('top').querySelector('h1').lang = 'en'; }
  if (fill) { const g = $('top').querySelector('.gap'); g.replaceWith(el('mark', '', split(w.sentence).w)); }
  for (const b of [...box.children]) {
    const right = b.dataset.id === w.id, chosen = picked && b.dataset.id === picked.id;
    if (!right && !chosen) { b.remove(); continue; }
    b.disabled = true;
    b.classList.add(right ? 'right' : 'wrong');
    b.append(el('small', '', right ? (good ? '答對了' : '正確答案') : '你選的'));
  }
  const tell = el('div', 'tell', fill ? null : el('p', 'en', w.en), fill ? el('p', 'en', w.word + ': ' + w.en) : null, from(w), learned(w.id) ? el('p', '', '這個字你記熟了，以後不會再考。') : null, kind === 'read' ? null : sounds(() => reading(w)));
  tell.setAttribute('role', 'status');
  const next = btn('go', round.queue.length ? '下一個' : '看結果', ask);
  box.append(tell, next);
  next.focus({ preventScroll: true });
}
function finish() {
  atEnd = true;
  const left = waiting().length, missed = [...round.missed].map(id => words.get(id)).filter(Boolean);
  hush();
  $('top').replaceChildren(
    el('h1', '', left ? '這輪練完了' : '今天該練的都練完了'),
    el('p', 'sub', `${round.total} 個字裡，第一次就答對 ${round.total - missed.length} 個。`),
    el('p', 'sub', left ? `還有 ${left} 個字可以練。` : active().length ? nextTime() : ALL_LEARNED));
  const ul = el('ul', 'miss', ...missed.map(w => { const b = el('strong', '', w.word); b.lang = 'en'; return el('li', '', b, w.zh); }));
  $('answers').replaceChildren(...(missed.length ? [el('h2', '', '這輪答錯過的字'), ul] : []),
    ...(active().length ? [btn('go', left ? `再練 ${Math.min(left, ROUND)} 個` : '還想練，再來一輪', newRound)] : []));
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
function drawList() {
  const all = mine().sort((a, b) => b.added.localeCompare(a.added) || a.word.localeCompare(b.word)), known = all.filter(w => learned(w.id));
  const row = (w, state) => {
    const name = el('strong', '', w.word); name.lang = 'en';
    return el('li', '', el('div', 'top', name, state), el('p', 'zh', w.zh), el('p', 'en', w.en), w.sentence ? sentence(w, 'en') : null, from(w), sounds(() => reading(w)));
  };
  $('count').textContent = `${SETS.find(x => x[0] === set)[1]}：${all.length} 個字`;
  $('known').hidden = !known.length;
  $('knowncount').textContent = `已經記熟：${known.length} 個`;
  $('knownrows').replaceChildren(...known.map(w => { const b = btn('back', '放回練習', () => putBack(w.id)); b.setAttribute('aria-label', `把 ${w.word} 放回練習`); return row(w, b); }));
  $('rows').replaceChildren(...all.filter(w => !learned(w.id)).map(w => {
    const p = progress(w.id);
    return row(w, el('span', '', !p ? '還沒練' : p.due <= day() ? '今天要練' : `${shortDay(p.due)} 再練`));
  }));
}
function putBack(id) { // the count towards learned starts again; how often it was right or wrong is kept
  hush();
  unsaved.set(id, { ...progress(id), level: 0, due: day() });
  store(id);
  drawList();
  $('knowncount').focus({ preventScroll: true });
}
function show(view) {
  hush(); halt();
  for (const v of ['practice', 'shadow', 'list']) {
    $(v).hidden = v !== view;
    if (v === view) $('tab-' + v).setAttribute('aria-current', 'page'); else $('tab-' + v).removeAttribute('aria-current');
  }
  $('sets').hidden = view === 'shadow';
  if (view === 'list') drawList(); else if (view === 'shadow') drawShadow(); else if (atEnd) finish(); else if (started && !round && active().length) newRound();
  scrollTo(0, 0);
}
for (const v of ['practice', 'shadow', 'list']) $('tab-' + v).onclick = () => { if (v === 'shadow') scene = null; show(v); };

// ---- choosing a set ----
function drawSets() {
  $('sets').replaceChildren(...SETS.map(([id, name]) => { const b = btn('', name, () => pickSet(id)); b.setAttribute('aria-pressed', id === set); b.dataset.set = id; return b; }));
}
function pickSet(id) {
  if (id === set) return;
  set = id;
  try { localStorage.setItem('set', id); } catch {}
  drawSets();
  if (!started) return;
  if (mine().length) newRound(); else { hush(); atEnd = false; round = null; message('這一組還沒有單字。'); }
  if (!$('list').hidden) drawList();
}
drawSets();

// ---- sound: the phone's own English voice ----
let heard = false, current = null, keep = [];
const hasVoice = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
document.body.toggleAttribute('data-voice', hasVoice());
const reading = w => [w.word, plain(w.sentence)].filter(Boolean);
const ICON = { play: 'M3 6v6h3l5 4V2L6 6zM13.5 5.5a5 5 0 0 1 0 7', stop: 'M4 4h10v10H4z' };
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 18 18'); svg.setAttribute('aria-hidden', 'true');
  for (const [k, v] of Object.entries({ d: ICON[name], fill: name === 'stop' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })) path.setAttribute(k, v);
  svg.append(path); return svg;
}
function sounds(lines, label = '聽', cls = '', broken) {
  const one = (text, rate) => { const b = btn('', '', () => press(b, lines(), rate, broken)); b.dataset.label = text; face(b, false); return b; };
  return el('div', 'snd ' + cls, one(label, 1), one('慢速', 0.7));
}
const face = (b, on) => b.replaceChildren(icon(on ? 'stop' : 'play'), on ? '停止' : b.dataset.label);
function hush() {
  if (!current) return;
  face(current.b, false); current = null;
  if (hasVoice()) speechSynthesis.cancel();
}
const tellNote = t => { const n = $('note'); if (n) n.textContent = t; };
async function press(b, lines, rate, broken) {
  if (current?.b === b) return hush();
  hush();
  const me = current = { b };
  face(b, true); tellNote('');
  let code = '';
  try { await speak(lines.map(text => ({ text })), rate); heard = true; } catch (e) { code = e?.code || 'unavailable'; }
  if (current !== me) return; // something newer is playing, or the question changed
  current = null; face(b, false);
  if (!code) return;
  if (code === 'stopped') return;
  if (broken) broken(); else tellNote('現在播不出聲音。');
}
// Two speakers: two known good ones if it has them, else one voice at two pitches.
function phoneVoice(who) {
  const names = who === 'b' ? /^(Aaron|Evan|Nathan|Tom|Alex|Microsoft (Guy|Andrew))/ : /^(Samantha|Nicky|Ava|Allison|Microsoft (Aria|Jenny))/;
  return (speechSynthesis.getVoices?.() || []).find(v => /^en[-_]US/.test(v.lang) && names.test(v.name));
}
// Say these lines, each { text, who }. Rejects with { code }. Only one thing speaks at a time.
function speak(lines, rate) {
  return new Promise((resolve, reject) => {
    if (!hasVoice()) return reject({ code: 'unavailable' });
    speechSynthesis.cancel();
    const late = setTimeout(() => { speechSynthesis.cancel(); reject({ code: 'unavailable' }); }, 5000); // some browsers stay silent without an error
    keep = lines.map(({ text, who }, i) => { // kept, or some browsers drop them before the end event
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = rate;
      if (who) { const v = phoneVoice(who); if (v && phoneVoice('a') && phoneVoice('b')) u.voice = v; else u.pitch = who === 'b' ? 0.75 : 1.1; }
      u.onstart = () => clearTimeout(late);
      u.onerror = e => { clearTimeout(late); reject({ code: /cancel|interrupt/.test(e.error) ? 'stopped' : 'unavailable' }); };
      if (i === lines.length - 1) u.onend = () => { clearTimeout(late); resolve(); };
      return u;
    });
    keep.forEach(u => speechSynthesis.speak(u));
  });
}

// ---- shadowing: hear a line, get time to say it, then the next line ----
let scenes = [], gotScenes = false, scene = null, at = 0, phase = 'ready', run = null, showText = false, slow = false, holdMs = 0, sceneNote = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let awake = null;
async function stayAwake(on) { // the phone would lock its screen while the person is only talking
  try { if (on) awake ||= await navigator.wakeLock?.request('screen'); else { const a = awake; awake = null; await a?.release(); } } catch {}
}
function halt() { // stop, and stay on this line
  if (!run) return;
  stayAwake(false);
  run = null; phase = 'stopped';
  if (hasVoice()) speechSynthesis.cancel();
}
async function playFrom(i) {
  halt();
  const me = run = {};
  at = i; sceneNote = ''; stayAwake(true);
  while (at < scene.lines.length) {
    const line = scene.lines[at];
    phase = 'listen'; drawShadow();
    const t0 = performance.now();
    try { await speak([line], slow ? 0.7 : 1); }
    catch (e) {
      if (run !== me) return;
      run = null; stayAwake(false); phase = 'stopped';
      sceneNote = e?.code === 'stopped' ? '' : '這句播不出聲音，再按一次「繼續」試試。';
      return drawShadow();
    }
    if (run !== me) return;
    // time to say it: a bit longer than the line itself took
    holdMs = Math.min(12000, Math.max(2500, Math.round((performance.now() - t0) * 1.3 + 800)));
    phase = 'repeat'; drawShadow();
    await sleep(holdMs);
    if (run !== me) return;
    at++;
  }
  run = null; stayAwake(false); at = 0; phase = 'end'; drawShadow();
}
function drawShadow() {
  const stage = $('stage'), box = $('controls');
  if (!hasVoice()) {
    stage.replaceChildren(el('h1', '', '跟讀'), el('p', 'sub', '這裡播不出聲音，所以沒辦法跟讀。單字練習還是可以用。'));
    return box.replaceChildren();
  }
  if (!scene) {
    stage.replaceChildren(el('h1', '', '跟讀'), el('p', 'sub', '聽一句，停一下，換你跟著說。先不看字。'));
    return box.replaceChildren(...(scenes.length ? scenes.map(x => {
      const b = btn('scene', '', () => { scene = x; at = 0; phase = 'ready'; showText = false; sceneNote = ''; drawShadow(); scrollTo(0, 0); });
      b.append(el('strong', '', x.title), el('span', '', [x.about, `${x.lines.length} 句`].filter(Boolean).join('　'))); return b;
    }) : [el('p', 'sub', gotScenes ? '還沒有對話。' : '正在讀取…')]));
  }
  const line = scene.lines[at], total = scene.lines.length, live = !!run;
  const title = { ready: '準備好就開始', listen: '聽', repeat: '換你說', stopped: '先停在這句', end: '這段練完了' }[phase];
  const bar = el('b'); if (phase === 'repeat') { bar.className = 'run'; bar.style.animationDuration = holdMs + 'ms'; }
  const hold = el('div', 'hold', bar); hold.style.visibility = phase === 'repeat' ? 'visible' : 'hidden';
  const text = el('div', 'lines');
  if (showText && phase !== 'end') { const en = el('p', 'say', line.text); en.lang = 'en'; text.append(en, line.zh ? el('p', '', line.zh) : ''); }
  const turn = el('p', 'turn', title); turn.setAttribute('role', 'status');
  stage.replaceChildren(el('p', 'ask', scene.title), phase === 'end' ? '' : el('p', 'from', `第 ${at + 1} 句，共 ${total} 句　${scene[line.who] || ''}`), turn, hold, text, el('p', 'note', sceneNote));
  const pick = (label, on, fn) => { const b = btn('', label, fn); b.setAttribute('aria-pressed', on); return b; };
  const focus = document.activeElement?.dataset?.key;
  const main = live ? btn('go', '停止', () => { halt(); drawShadow(); }) : btn('go', phase === 'end' ? '再練一次' : phase === 'ready' ? '開始' : '繼續', () => playFrom(at));
  const again = btn('', '再聽這句', () => playFrom(at)), words = btn('', showText ? '藏起文字' : '顯示文字', () => { showText = !showText; drawText(); });
  main.dataset.key = 'main'; again.dataset.key = 'again'; words.dataset.key = 'words';
  words.setAttribute('aria-pressed', showText);
  box.replaceChildren(main, ...(phase === 'end' || phase === 'ready' ? [] : [el('div', 'pair', again, words)]),
    el('div', 'pair', pick('正常速度', !slow, () => { slow = false; drawShadow(); }), pick('慢一點', slow, () => { slow = true; drawShadow(); })),
    btn('plain', '換一段', () => { halt(); scene = null; drawShadow(); scrollTo(0, 0); }));
  if (focus) box.querySelector(`[data-key=${focus}]`)?.focus({ preventScroll: true });
}
function drawText() { // without touching the countdown bar
  const line = scene.lines[at], text = $('stage').querySelector('.lines'), b = $('controls').querySelector('[data-key=words]');
  const en = el('p', 'say', line.text); en.lang = 'en';
  text.replaceChildren(...(showText ? [en, line.zh ? el('p', '', line.zh) : ''] : []));
  b.textContent = showText ? '藏起文字' : '顯示文字'; b.setAttribute('aria-pressed', showText);
}
function readScene(d) {
  const x = d.data() || {}, lines = (Array.isArray(x.lines) ? x.lines : []).map(l => ({ who: l?.who === 'b' ? 'b' : 'a', text: str(l?.text), zh: str(l?.zh) })).filter(l => l.text);
  return str(x.title) && lines.length ? { id: d.id, title: str(x.title), about: str(x.about), a: str(x.a), b: str(x.b), added: str(x.added), lines } : null;
}
const quiet = () => { hush(); if (run) { halt(); if (!$('shadow').hidden) drawShadow(); } };
addEventListener('pagehide', quiet);
document.addEventListener('visibilitychange', () => { if (document.hidden) quiet(); });

// ---- signed in: is everything saved ----
const PROBLEM = { offline: '連上網路後會自動再存。', denied: '雲端不讓存，請檢查 Firebase 的規則。', full: '今天的免費額度用完了，明天會自動再存。', error: '雲端現在有問題，等一下會自動再試。' };
function drawCloud() {
  const c = site.cloud.state();
  const text = c.problem ? `${c.waiting ? `有 ${c.waiting} 個字的答案` : '現在連不到雲端。答案'}還沒存上去，${PROBLEM[c.problem] || PROBLEM.error}` : c.waiting ? '正在存到雲端…' : '答案已經存到雲端。';
  $('cloud').replaceChildren(el('p', '', !c.waiting && c.problem ? PROBLEM[c.problem] || PROBLEM.error : text), btn('plain', '登出', async () => {
    if (await site.cloud.signOut()) location.reload(); else warn('還有答案沒存到雲端，連上網路再登出。');
  }));
}

// ---- not signed in: nothing but this ----
let first = false; // first time: make a password
const SAY = {
  wrong: 'Email 或密碼不對。', many: '試太多次了，等幾分鐘再試。', offline: '現在連不上網路。', weak: '密碼太短，至少要 8 個字。', exists: '這個 Email 已經建立過密碼，直接登入就好。',
  notopen: 'Firebase 還沒打開 Email/Password 登入。', setup: '設定不對，請按「重貼設定」。', denied: '密碼對了，但資料庫不讓讀。請檢查 Firestore 的規則貼好了沒有。', nodb: '密碼對了，但找不到資料庫。請先在 Firebase 建立 Firestore。', error: '現在登入不了，等一下再試。',
};
function gate(note = '') {
  const c = site.cloud.state(), box = $('gatebox');
  document.body.toggleAttribute('data-gate', !c.signedIn);
  if (c.signedIn) return box.replaceChildren();
  const say = el('p', 'note', note), go = el('button', 'go'), form = el('form'); say.setAttribute('role', 'alert');
  if (!c.setUp) {
    const area = Object.assign(el('textarea'), { rows: 7, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', required: true });
    go.textContent = '下一步';
    form.append(el('label', '', '第一次使用：把 Firebase 給你的設定整段貼進來', area), go, say);
    form.onsubmit = e => { e.preventDefault(); if (site.cloud.setUp(area.value)) gate(); else say.textContent = '這段裡面找不到 projectId 和 apiKey，請整段重新複製。'; };
  } else {
    const mail = el('input'), pass = el('input');
    Object.assign(mail, { type: 'email', name: 'email', autocomplete: 'username', required: true });
    Object.assign(pass, { type: 'password', name: 'password', autocomplete: first ? 'new-password' : 'current-password', required: true });
    if (first) pass.minLength = 8;
    go.textContent = first ? '建立密碼並登入' : '登入';
    form.append(el('label', '', 'Email', mail), el('label', '', first ? '自己取一個新密碼，至少 8 個字' : '密碼', pass), go, say);
    form.onsubmit = async e => {
      e.preventDefault(); if (go.disabled) return;
      if (first && pass.value.length < 8) { say.textContent = SAY.weak; return; }
      go.disabled = true; say.textContent = '正在登入…';
      try { await site.cloud[first ? 'signUp' : 'signIn'](mail.value.trim(), pass.value); }
      catch (x) {
        if (first && ['exists', 'denied', 'nodb', 'error', 'offline'].includes(x?.code)) { first = x.code === 'offline'; const m = mail.value; gate(SAY[x.code]); box.querySelector('input').value = m; return; }
        pass.value = ''; go.disabled = false; say.textContent = SAY[x?.code] || SAY.error; return;
      }
      gate(); start();
    };
    form.append(btn('plain', first ? '我已經有密碼' : '第一次用，建立密碼', () => { first = !first; gate(); }), btn('plain', '重貼設定', () => { site.cloud.forgetSetup(); gate(); }));
  }
  box.replaceChildren(el('h1', '', '單字練習'), form);
}
site.cloud.onChange(() => {
  const c = site.cloud.state();
  if (begun && !c.signedIn) return location.reload(); // the login has ended: show nothing but the gate
  if (c.signedIn) drawCloud();
});

// ---- loading ----
const message = t => { $('top').replaceChildren(el('p', 'sub', t)); $('answers').replaceChildren(); };
function noWords() { // right after the first sign-in: the words are waiting to be locked
  const code = site.cloud.state().code, copy = btn('go', '複製代碼', async () => {
    try { await navigator.clipboard.writeText(code); copy.textContent = '複製好了'; } catch { getSelection().selectAllChildren(line); copy.textContent = '請長按上面的代碼複製'; }
  }), line = el('p', 'code', code);
  $('top').replaceChildren(el('h1', '', '登入好了'), el('p', 'sub', '還差單字。把這段代碼傳給 Claude，單字就會鎖好送進來。'), line, el('p', 'sub', '這段代碼只能上鎖，不能打開，傳出去沒關係。'));
  $('answers').replaceChildren(copy, btn('plain', '看看單字到了沒', () => site.cloud.sync(true)));
}
function refresh() {
  if (!gotWords || !gotProgress) return;
  if (!started) {
    if (!words.size) return noWords();
    started = true;
    if (!mine().length) { set = 'talk'; drawSets(); }
    if (mine().length) newRound(); else message('這一組還沒有單字。');
  } else if (!round) { if (mine().length) newRound(); }
  else if (atEnd) finish();
  if (!$('list').hidden) drawList();
}
function readWord(d) {
  const x = d.data() || {}, w = { id: d.id, word: str(x.word), pos: str(x.pos), zh: str(x.zh), en: str(x.en), sentence: str(x.sentence), sentence_from: str(x.sentence_from), added: str(x.added), set: ['toefl', 'gre'].includes(x.set) ? x.set : 'talk' };
  return w.word && w.zh ? w : null; // a half-written entry is left out, not shown broken
}
function readProgress(d) {
  const x = d.data() || {};
  return { level: Math.max(0, Math.min(LEARNED, Math.floor(+x.level) || 0)), due: /^\d{4}-\d\d-\d\d$/.test(x.due) ? x.due : day(), right: +x.right || 0, wrong: +x.wrong || 0, last: str(x.last) };
}
let begun = false;
function start() {
  if (begun) return;
  begun = true; drawCloud();
  const db = site.db;
  db.collection('words').onSnapshot(s => { words = new Map(s.docs.map(readWord).filter(Boolean).map(w => [w.id, w])); gotWords = true; refresh(); });
  db.collection('scenes').onSnapshot(s => {
    scenes = s.docs.map(readScene).filter(Boolean).sort((a, b) => b.added.localeCompare(a.added) || a.id.localeCompare(b.id)); gotScenes = true;
    if (!$('shadow').hidden && !scene) drawShadow();
  });
  db.collection('progress').onSnapshot(s => { saved = new Map(s.docs.map(d => [d.id, readProgress(d)])); gotProgress = true; refresh(); });
}
gate();
if (site.cloud.state().signedIn) start();
navigator.serviceWorker?.register('sw.js').catch(e => console.warn('offline copy', e));
}
