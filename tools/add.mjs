// Adds words or scenes. Run in this folder:  node tools/add.mjs /path/to/new.json
// new.json: { "words": { "<id>": {...} }, "scenes": { "<id>": {...} } }, either part alone is fine.
//   A skipped word that really is a different word (car and caring): add  --different=caring
// Checks everything first. A word that is already in, in any form, is skipped and named. Anything wrong: nothing is written.
import { readFileSync, writeFileSync } from 'node:fs';
const load = f => JSON.parse(readFileSync(f, 'utf8'));
const stop = why => { console.error('NOTHING WRITTEN: ' + why); process.exit(1); };
const text = (o, k) => typeof o?.[k] === 'string' && o[k].trim() === o[k] && o[k] !== '';
const idOf = w => w.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const dayOk = d => /^20\d\d-\d\d-\d\d$/.test(d || '') && !isNaN(Date.parse(d));
// condemned, condemns, condemning -> the same key as condemn
const stems = id => {
  const all = new Set([id]), [first, ...rest] = id.split('-'), join = x => [x, ...rest].join('-');
  for (const [end, put] of [['ied', 'y'], ['ies', 'y'], ['ing', ''], ['ing', 'e'], ['ed', ''], ['ed', 'e'], ['es', ''], ['s', '']])
    if (first.endsWith(end) && first.length - end.length >= 3 && !(end === 's' && first.endsWith('ss'))) { const x = first.slice(0, -end.length); all.add(join(x + put)); if (!put && /([b-df-hj-np-tv-z])\1$/.test(x)) all.add(join(x.slice(0, -1))); }
  if (rest.length && /s$/.test(id) && !/ss$/.test(id)) all.add(id.slice(0, -1));
  return all;
};
const FIELDS = ['word', 'pos', 'zh', 'en', 'sentence', 'sentence_from', 'added', 'set'];

const different = (process.argv.find(a => a.startsWith('--different=')) || '').slice(12).split(',');
const file = process.argv[2] || stop('no file given');
const fresh = load(file), words = load('words.json'), scenes = load('scenes.json');
for (const k of Object.keys(fresh)) if (!['words', 'scenes'].includes(k)) stop(`unknown part "${k}"`);
const added = [], skipped = [];
for (const [id, w] of Object.entries(fresh.words || {})) {
  const bad = why => stop(`${id}: ${why}`);
  if (!w || typeof w !== 'object') bad('not an entry');
  for (const k of FIELDS.slice(0, 7)) if (!text(w, k)) bad(`"${k}" is missing or empty`);
  for (const k of Object.keys(w)) if (!FIELDS.includes(k)) bad(`unknown field "${k}"`);
  if (id !== idOf(w.word)) bad(`the id must be "${idOf(w.word)}"`);
  if (!['n', 'v', 'adj', 'adv', 'prep', 'phrase'].includes(w.pos)) bad(`pos "${w.pos}"`);
  if (!/^[^\[\]]*\[[^\[\]]+\][^\[\]]*$/.test(w.sentence)) bad('the sentence needs exactly one [word]');
  if (!['talk', 'example'].includes(w.sentence_from)) bad(`sentence_from "${w.sentence_from}"`);
  if (!dayOk(w.added)) bad(`added "${w.added}"`);
  if ('set' in w && !['toefl', 'gre'].includes(w.set)) bad(`set "${w.set}"`);
  if (!/[\u4e00-\u9fff]/.test(w.zh)) bad('zh has no Chinese');
  const mine = stems(id), same = id in words ? id : different.includes(id) ? null : Object.keys(words).find(k => mine.has(k) || stems(k).has(id));
  if (same) { skipped.push(`${id} (already in as ${same})`); continue; }
  words[id] = Object.fromEntries(FIELDS.filter(k => k in w).map(k => [k, w[k]])); added.push(id);
}
for (const [id, s] of Object.entries(fresh.scenes || {})) {
  const bad = why => stop(`scene ${id}: ${why}`);
  if (!/^\d\d-[a-z0-9-]+$/.test(id)) bad('the id must look like 07-coffee-shop');
  for (const k of ['title', 'about', 'a', 'b', 'added']) if (!text(s, k)) bad(`"${k}" is missing or empty`);
  if (!dayOk(s.added)) bad(`added "${s.added}"`);
  if (!Array.isArray(s.lines) || !s.lines.length || !s.lines.every(l => ['a', 'b'].includes(l?.who) && text(l, 'text') && text(l, 'zh'))) bad('lines');
  if (id in scenes) { skipped.push(`scene ${id}`); continue; }
  scenes[id] = s; added.push(`scene ${id}`);
}
const save = (f, all) => writeFileSync(f, '{\n' + Object.keys(all).sort().map(k => JSON.stringify(k) + ': ' + JSON.stringify(all[k])).join(',\n') + '\n}\n');
if (added.length) { save('words.json', words); save('scenes.json', scenes); }
console.log(`ADDED ${added.length}: ${added.join(', ') || '-'}\nSKIPPED ${skipped.length}: ${skipped.join(', ') || '-'}\nTOTAL ${Object.keys(words).length} words, ${Object.keys(scenes).length} scenes`);
