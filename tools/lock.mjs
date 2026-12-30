// Lock new words or scenes so that they can wait in the public box.json without anyone reading them.
//   node tools/lock.mjs new.json          new.json: { "words": { "<id>": {...} }, "scenes": { "<id>": {...} }, "replace": false }
//   node tools/lock.mjs --code LOCK-...   the first time: keep the owner's lock in lock.txt. It can only lock, never open.
// Keep new.json outside this folder: it must never be committed. "replace": true also overwrites entries that are already there.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import { resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), at = n => resolve(root, n);
const stop = m => { console.error('Nothing written. ' + m); process.exit(1); };
const b64 = s => new Uint8Array(Buffer.from(s, 'base64url')), to64 = u => Buffer.from(u).toString('base64url');
const EC = { name: 'ECDH', namedCurve: 'P-256' }, bytes = s => new TextEncoder().encode(s);
async function lockOf(code) {
  const m = /^LOCK-([A-Za-z0-9_-]{87})$/.exec(code.trim());
  try { return await crypto.subtle.importKey('raw', b64(m[1]), EC, false, []); } catch { stop('That lock code is not complete.'); }
}
const [arg, code] = process.argv.slice(2);
if (arg === '--code') { await lockOf(code || ''); writeFileSync(at('lock.txt'), code.trim() + '\n'); console.log('lock kept'); process.exit(0); }
if (!arg) stop('Which file?');
const file = resolve(arg);
if (file.startsWith(root + sep)) stop('Keep the word file outside this folder, so that it cannot be committed.');
if (!existsSync(at('lock.txt'))) stop('No lock yet: run --code first.');
const batch = JSON.parse(readFileSync(file, 'utf8')), errors = [];
const text = v => typeof v === 'string' && v.trim() !== '', today = /^\d{4}-\d\d-\d\d$/;
const idOf = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
for (const k of Object.keys(batch)) if (!['words', 'scenes', 'replace'].includes(k)) errors.push(k + '?');
for (const [id, w] of Object.entries(batch.words || {})) {
  const no = ['word', 'pos', 'zh', 'en', 'sentence', 'sentence_from', 'added'].filter(k => !text(w[k]));
  if (no.length) { errors.push(`${id}: no ${no.join(', ')}`); continue; }
  if (id !== idOf(w.word)) errors.push(`${id}: id should be ${idOf(w.word)}`);
  if (!['n', 'v', 'adj', 'adv', 'prep', 'phrase'].includes(w.pos)) errors.push(id + ': pos');
  if (!/^[^\[\]]*\[[^\[\]]+\][^\[\]]*$/.test(w.sentence)) errors.push(id + ': the sentence needs exactly one [word]');
  if (!['talk', 'example'].includes(w.sentence_from)) errors.push(id + ': sentence_from');
  if (!today.test(w.added)) errors.push(id + ': added');
  if ('set' in w && !['toefl', 'gre'].includes(w.set)) errors.push(id + ': set');
}
for (const [id, s] of Object.entries(batch.scenes || {})) {
  if (!/^\d\d-[a-z0-9-]+$/.test(id)) errors.push(id + ': id');
  if (!['title', 'about', 'a', 'b'].every(k => text(s[k])) || !today.test(s.added)) errors.push(id + ': title, about, a, b or added');
  if (!Array.isArray(s.lines) || !s.lines.length || s.lines.some(l => !['a', 'b'].includes(l.who) || !text(l.text) || !text(l.zh))) errors.push(id + ': lines');
}
const count = Object.keys(batch.words || {}).length + Object.keys(batch.scenes || {}).length;
if (!count) errors.push('no words or scenes');
if (errors.length) stop('\n' + errors.join('\n'));
const theirs = await lockOf(readFileSync(at('lock.txt'), 'utf8')), pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), id = new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '-' + to64(crypto.getRandomValues(new Uint8Array(4)));
const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, pair.privateKey, 256), 'HKDF', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: mine, info: bytes('word-practice') }, shared, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(id) }, key, bytes(JSON.stringify(batch)));
const box = JSON.parse(readFileSync(at('box.json'), 'utf8'));
box.push({ id, key: to64(mine), iv: to64(iv), data: to64(data) });
writeFileSync(at('box.json'), '[\n' + box.map(x => JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(`locked ${count} entries as ${id}. Commit box.json only.`);
