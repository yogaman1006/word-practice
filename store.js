'use strict';
// This page holds no words. After the owner signs in, words, scenes and answers come from their own Firestore,
// where the rules (firestore.rules) let each account reach only its own space: private/<uid>/box/<name>.
//   words, scenes  items: { id: JSON text }, words also done: { batch id: date }
//   answers        items: { id: JSON text }
//   lock           the key pair that new words are locked with (see box.json and tools/lock.mjs)
// A copy stays on the phone while signed in, so practice works with no network. Signing out removes it.
window.site = (() => {
  const KEY = 'word-practice.';
  const read = (k, none) => { try { return JSON.parse(localStorage.getItem(KEY + k)) ?? none; } catch { return none; } };
  const write = (k, v) => localStorage.setItem(KEY + k, JSON.stringify(v)); // throws when the phone refuses: the page then says so
  const PLACE = { words: 'words', scenes: 'scenes', progress: 'answers' };
  const listeners = { words: [], scenes: [], progress: [] };
  const tell = name => listeners[name].forEach(f => f({ docs: Object.entries(read(PLACE[name], {})).map(([id, d]) => ({ id, data: () => d })) }));

  const at = { login: 'https://identitytoolkit.googleapis.com/v1', token: 'https://securetoken.googleapis.com/v1', store: 'https://firestore.googleapis.com/v1', ...read('urls', {}) };
  let c = read('setup', null), me = c ? read('login', null) : null;
  let idToken = null, until = 0, problem = '', full = false, busy = null, timer = 0, seen = 0, ready = !!me && read('ready', false);
  const changed = [], notify = () => changed.forEach(f => f());
  const waiting = () => Object.keys(read('waiting', {}));
  const fail = code => Object.assign(Error(code), { code });

  async function call(url, options) {
    let r;
    try { r = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) }); } catch { throw fail('offline'); }
    const body = await r.json().catch(() => ({}));
    if (r.ok) return body;
    const why = String((Array.isArray(body) ? body[0] : body)?.error?.message || '');
    throw Object.assign(fail(r.status === 429 || /RESOURCE_EXHAUSTED/.test(why) ? 'full' : r.status === 403 ? 'denied' : r.status === 404 ? 'nodb' : 'error'), { status: r.status, why });
  }
  const json = (url, body, headers = {}, more = {}) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), ...more });

  async function token() {
    if (idToken && Date.now() < until - 60000) return idToken;
    try {
      const t = await call(`${at.token}/token?key=${encodeURIComponent(c.apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: me.refresh }) });
      idToken = t.id_token; until = Date.now() + t.expires_in * 1000;
      if (t.refresh_token !== me.refresh) { me = { ...me, refresh: t.refresh_token }; write('login', me); }
      return idToken;
    } catch (e) {
      if (e.status === 400) { me = null; idToken = null; localStorage.removeItem(KEY + 'login'); } // the login has ended. What is on the phone waits for the next one
      throw e;
    }
  }

  // ---- Firestore ----
  const docs = () => `projects/${c.projectId}/databases/(default)/documents`;
  const name = n => `${docs()}/private/${me.uid}/box/${n}`;
  const auth = async () => ({ Authorization: 'Bearer ' + await token() });
  async function get(names) {
    const rows = await json(`${at.store}/${docs()}:batchGet`, { documents: names.map(name) }, await auth());
    return Object.fromEntries(rows.filter(r => r.found).map(r => [r.found.name.split('/').pop(), r.found.fields || {}]));
  }
  const text = s => ({ stringValue: s });
  const field = (map, id) => map + '.`' + id.replace(/[\\`]/g, '\\$&') + '`';
  // maps: { items: { id: text }, done: { id: text } }. Only the ids given are written, everything else in the document stays.
  const change = (n, maps, condition) => ({
    update: { name: name(n), fields: Object.fromEntries(Object.entries(maps).map(([m, all]) => [m, { mapValue: { fields: Object.fromEntries(Object.entries(all).map(([id, v]) => [id, text(v)])) } }])) },
    updateMask: { fieldPaths: Object.entries(maps).flatMap(([m, all]) => Object.keys(all).map(id => field(m, id))) },
    ...(condition ? { currentDocument: condition } : {}),
  });
  const commit = async (writes, more) => json(`${at.store}/${docs()}:commit`, { writes }, await auth(), more);
  const entries = f => Object.entries(f?.mapValue?.fields || {});
  function parsed(f) { const all = {}; for (const [id, v] of entries(f)) try { all[id] = JSON.parse(v.stringValue); } catch {} return all; }

  // ---- new words arrive locked ----
  // box.json is public but unreadable: each batch is locked with the public half of this key pair, and only the half in the owner's Firestore opens it.
  const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0));
  const to64 = u => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  async function makeLock() {
    const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
    return { open: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)), code: 'LOCK-' + to64(await crypto.subtle.exportKey('raw', pair.publicKey)) };
  }
  async function unlock(item, open) {
    const mine = await crypto.subtle.importKey('jwk', JSON.parse(open), EC, false, ['deriveBits']);
    const theirs = await crypto.subtle.importKey('raw', b64(item.key), EC, false, []);
    const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine, 256), 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: b64(item.key), info: new TextEncoder().encode('word-practice') }, shared, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(item.iv), additionalData: new TextEncoder().encode(item.id) }, key, b64(item.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function takeNew(cloud) {
    let box;
    try { const r = await fetch('box.json', { cache: 'no-cache', signal: AbortSignal.timeout(20000) }); if (!r.ok) return; box = await r.json(); } catch { return; }
    const done = new Set(entries(cloud.words?.done).map(([id]) => id));
    for (const item of Array.isArray(box) ? box : []) {
      if (!item?.id || done.has(item.id)) continue;
      let batch;
      try { batch = await unlock(item, cloud.lock.open.stringValue); } catch (e) { console.warn('cannot open', item.id, e); continue; } // locked for someone else, or damaged
      const add = {};
      for (const n of ['words', 'scenes']) {
        const have = read(n, {});
        add[n] = Object.fromEntries(Object.entries(batch[n] || {}).filter(([id]) => batch.replace || !(id in have)));
      }
      const writes = [change('words', { items: Object.fromEntries(Object.entries(add.words).map(([id, w]) => [id, JSON.stringify(w)])), done: { [item.id]: new Date().toISOString() } })];
      if (Object.keys(add.scenes).length) writes.push(change('scenes', { items: Object.fromEntries(Object.entries(add.scenes).map(([id, w]) => [id, JSON.stringify(w)])) }));
      await commit(writes); // all or nothing, so a batch is never half in
      for (const n of ['words', 'scenes']) if (Object.keys(add[n]).length) { write(n, { ...read(n, {}), ...add[n] }); tell(n); }
    }
  }

  // ---- answers ----
  // Which of two records of the same word to keep: the one with more answers behind it, else the newest.
  // So a few answers given on a phone that was behind cannot wipe out weeks of practice.
  const total = x => (x?.right || 0) + (x?.wrong || 0);
  const beats = (x, y) => !y || (total(x) - total(y) || (x.at || 0) - (y.at || 0)) > 0;
  function mergeAnswers(cloud) {
    const mine = read('answers', {}), left = read('waiting', {});
    let news = false;
    for (const id of Object.keys(cloud)) if (beats(cloud[id], mine[id])) { mine[id] = cloud[id]; delete left[id]; news = true; }
    for (const id of Object.keys(mine)) if (beats(mine[id], cloud[id])) left[id] = 1;
    write('answers', mine); write('waiting', left);
    if (news) tell('progress');
  }
  async function push() {
    const mine = read('answers', {}), ids = waiting().filter(id => mine[id]);
    if (!ids.length) return;
    await commit([change('answers', { items: Object.fromEntries(ids.map(id => [id, JSON.stringify(mine[id])])) })], { keepalive: ids.length < 100 });
    const now = read('answers', {}), left = read('waiting', {});
    for (const id of ids) if (now[id]?.at === mine[id].at) delete left[id]; // answered again meanwhile: still waiting
    write('waiting', left);
  }
  async function pullAll() {
    let cloud = await get(['words', 'scenes', 'answers', 'lock']);
    if (!cloud.lock) {
      const l = await makeLock();
      try { await commit([{ update: { name: name('lock'), fields: { open: text(l.open), code: text(l.code) } }, currentDocument: { exists: false } }]); }
      catch (e) { if (e.status !== 409 && e.status !== 400) throw e; } // another phone was first
      cloud = { ...cloud, ...await get(['lock']) };
    }
    write('code', cloud.lock.code.stringValue);
    for (const n of ['words', 'scenes']) {
      const all = parsed(cloud[n]?.items);
      if (JSON.stringify(all) !== JSON.stringify(read(n, null))) { write(n, all); tell(n); }
    }
    mergeAnswers(parsed(cloud.answers?.items));
    await takeNew(cloud);
    seen = Date.now();
    if (!ready) { write('ready', true); ready = true; tell('words'); tell('scenes'); tell('progress'); }
  }
  // everything: also look for words, scenes and answers from elsewhere. Otherwise only send what is waiting.
  function sync(everything) {
    clearTimeout(timer);
    full ||= !!everything;
    if (!c || !me) return Promise.resolve();
    if (busy) { timer = setTimeout(sync, 1000); return busy; }
    busy = (async () => {
      const all = full; full = false;
      try {
        if (all) await pullAll(); else if (waiting().length) mergeAnswers(parsed((await get(['answers'])).answers?.items));
        await push(); problem = '';
      } catch (e) { console.warn('cloud', e.code, e.why || e); full ||= all; problem = me ? e.code || 'error' : ''; }
      finally { busy = null; notify(); }
    })();
    return busy;
  }
  addEventListener('online', () => sync(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (waiting().length) sync(); } // save before the phone puts the page to sleep
    else if (Date.now() - seen > 60000 || problem) sync(true); // a home screen app stays open for days: look for new words
  });
  navigator.storage?.persist?.().catch(() => {});

  const enter = async (path, email, password) => {
    let r;
    try { r = await json(`${at.login}/accounts:${path}?key=${encodeURIComponent(c.apiKey)}`, { email, password, returnSecureToken: true }); }
    catch (e) {
      throw /TOO_MANY/.test(e.why) ? fail('many') : /EMAIL_EXISTS/.test(e.why) ? fail('exists') : /WEAK_PASSWORD/.test(e.why) ? fail('weak') : /INVALID_LOGIN|INVALID_PASSWORD|INVALID_EMAIL|EMAIL_NOT_FOUND|USER_DISABLED/.test(e.why) ? fail('wrong')
        : /OPERATION_NOT_ALLOWED|PASSWORD_LOGIN_DISABLED|CONFIGURATION_NOT_FOUND|ADMIN_ONLY/.test(e.why) ? fail('notopen') : /API key|API_KEY/i.test(e.why) ? fail('setup') : e;
    }
    const last = read('owner', null);
    if (last && last !== r.localId) wipe(); // another account: nothing from the one before may show
    write('owner', r.localId);
    me = { uid: r.localId, refresh: r.refreshToken }; idToken = r.idToken; until = Date.now() + r.expiresIn * 1000;
    write('login', me); ready = read('ready', false);
    await sync(true);
    if (!ready) { const code = problem || 'error'; me = null; idToken = null; problem = ''; localStorage.removeItem(KEY + 'login'); throw fail(code === 'denied' || code === 'nodb' ? code : code === 'offline' ? code : 'error'); }
  };
  const wipe = () => { for (const k of ['words', 'scenes', 'answers', 'waiting', 'code', 'ready', 'login', 'owner']) localStorage.removeItem(KEY + k); };

  return {
    db: {
      collection: n => ({ onSnapshot(f) { listeners[n].push(f); if (ready) queueMicrotask(() => tell(n)); } }),
      doc: path => ({ async set(d) {
        const id = path.slice('progress/'.length), mine = read('answers', {}), left = read('waiting', {});
        mine[id] = { ...d, at: Math.max(Date.now(), (mine[id]?.at || 0) + 1) }; left[id] = 1;
        write('answers', mine); write('waiting', left);
        clearTimeout(timer); timer = setTimeout(sync, 1500); // answers in a quick row go up together
        notify();
      } }),
    },
    cloud: {
      state: () => ({ setUp: !!c, signedIn: !!me && ready, waiting: waiting().length, problem, code: read('code', '') }),
      onChange: f => { changed.push(f); },
      sync,
      // the text Firebase shows after registering a web app, whole or in part
      setUp(pasted) {
        const pick = k => new RegExp(`["']?${k}["']?\\s*[:=]\\s*["'“”‘’]([^"'“”‘’\\s]+)["'“”‘’]`).exec(pasted)?.[1];
        const projectId = pick('projectId'), apiKey = pick('apiKey');
        if (!projectId || !apiKey || !/^[a-z0-9-]+$/.test(projectId)) return false;
        c = { projectId, apiKey }; write('setup', c); notify(); return true;
      },
      forgetSetup() { c = null; localStorage.removeItem(KEY + 'setup'); notify(); },
      signIn: (email, password) => enter('signInWithPassword', email, password),
      signUp: (email, password) => enter('signUp', email, password),
      // Takes everything off this phone. Refuses while an answer has not reached the cloud.
      async signOut() {
        if (waiting().length) await sync();
        if (waiting().length) return false;
        wipe(); me = null; idToken = null; ready = false; return true;
      },
    },
  };
})();
if (window.site.cloud.state().signedIn) window.site.cloud.sync(true);
