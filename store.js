'use strict';
// Words, listening lines and the list of recordings: words.json, listening.json, audio/index.json, one entry a line. Change those files and every phone shows it, nothing to rebuild.
// Answers: only in this browser, on this device. Nothing is sent anywhere.
window.site = (() => {
  const KEY = 'word-practice.';
  const read = (k, none) => { try { return JSON.parse(localStorage.getItem(KEY + k)) ?? none; } catch { return none; } };
  const write = (k, v) => localStorage.setItem(KEY + k, JSON.stringify(v)); // throws when the phone refuses: the page then says so
  const listeners = { words: [], listening: [], 'audio/index': [], progress: [], ears: [] }, last = {};
  const tell = (name, all) => { last[name] = all; listeners[name].forEach(f => f({ docs: Object.entries(all).map(([id, d]) => ({ id, data: () => d })) })); };
  const good = all => all && typeof all === 'object' && !Array.isArray(all) && Object.keys(all).length > 0;
  const FILES = ['words', 'listening', 'audio/index'];
  let seen = 0;

  // The copy from last time shows at once, then the newest one. A file that does not arrive or is damaged changes nothing.
  async function load(name) {
    let all = null;
    try {
      const r = await fetch(name + '.json', { cache: 'no-cache' });
      if (r.ok) all = await r.json();
    } catch (e) { console.warn(name, e); }
    if (!good(all)) return last[name] || tell(name, {});
    if (JSON.stringify(all) === JSON.stringify(last[name])) return;
    try { write(name, all); } catch {} // no room: the offline copy in sw.js still has it
    tell(name, all);
  }
  const update = () => { seen = Date.now(); FILES.forEach(load); };

  function start() {
    for (const k of ['setup', 'login', 'owner', 'code', 'ready', 'waiting', 'urls', 'scenes']) localStorage.removeItem(KEY + k); // left by an earlier version
    tell('progress', read('answers', {}));
    tell('ears', read('ears', {}));
    for (const n of ['audio/index', 'listening', 'words']) { const kept = read(n, null); if (good(kept)) tell(n, kept); }
    update();
    addEventListener('online', update);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - seen > 60000) update(); }); // a home screen app stays open for days
    navigator.storage?.persist?.().catch(() => {}); // ask the phone not to clear the answers
  }
  return {
    start,
    db: {
      collection: n => ({ onSnapshot(f) { listeners[n].push(f); } }),
      doc: path => ({ async set(d) { const [part, id] = path.split('/'), key = part === 'progress' ? 'answers' : part; write(key, { ...read(key, {}), [id]: d }); } }),
    },
  };
})();
