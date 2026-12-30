// Adds words or scenes. Run in this folder:  node tools/add.mjs /path/to/new.json
// new.json: { "words": { "<id>": {...} }, "scenes": { "<id>": {...} } }, either part alone is fine.
//   A skipped word that really is a different word (car and caring): add  --different=caring
//   "group" is the Chinese name of a meaning group already in words.json. "after": "<id>" puts the word right behind a related
//   one of the same group (it is not saved). Without it the word goes to the end of its group.
//   Nothing fits: add  --new-group=名稱  and the group goes to the end, or behind the group of the word in "after".
//   "near": ["<id>"] names words with almost the same meaning, so the page never offers both as answers. Leave it out otherwise.
// node tools/add.mjs --groups   lists the groups and their words.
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
const FIELDS = ['word', 'pos', 'zh', 'en', 'sentence', 'sentence_from', 'added', 'group', 'set', 'near'];

const different = (process.argv.find(a => a.startsWith('--different=')) || '').slice(12).split(',');
const newGroup = (process.argv.find(a => a.startsWith('--new-group=')) || '').slice(12);
if (process.argv.includes('--groups')) {
  const all = {}; for (const [id, w] of Object.entries(load('words.json'))) (all[w.group] ||= []).push(id);
  for (const [g, ids] of Object.entries(all)) console.log(`${g} (${ids.length}): ${ids.join(', ')}`);
  process.exit();
}
const file = process.argv[2] || stop('no file given');
const fresh = load(file), scenes = load('scenes.json');
let words = load('words.json');
for (const k of Object.keys(fresh)) if (!['words', 'scenes'].includes(k)) stop(`unknown part "${k}"`);
const added = [], skipped = [];
for (const [id, given] of Object.entries(fresh.words || {})) {
  const { after, ...w } = given || {};
  const bad = why => stop(`${id}: ${why}`);
  for (const k of FIELDS.slice(0, 8)) if (!text(w, k)) bad(`"${k}" is missing or empty`);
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
  const list = Object.entries(words), groupOf = k => words[k].group;
  if (after !== undefined && !(after in words)) bad(`"after": there is no word "${after}"`);
  if (w.near !== undefined && !(Array.isArray(w.near) && w.near.length && w.near.every(n => n in words))) bad('"near" must list ids that are in words.json');
  let at;
  if (list.some(([, x]) => x.group === w.group)) {
    if (after !== undefined && groupOf(after) !== w.group) bad(`"after": "${after}" is in the group ${groupOf(after)}`);
    at = after !== undefined ? list.findIndex(([k]) => k === after) : list.findLastIndex(([, x]) => x.group === w.group);
  } else {
    if (w.group !== newGroup) bad(`there is no group "${w.group}". Groups: ${[...new Set(list.map(([, x]) => x.group))].join('、')}`);
    at = after !== undefined ? list.findLastIndex(([, x]) => x.group === groupOf(after)) : list.length - 1;
  }
  list.splice(at + 1, 0, [id, Object.fromEntries(FIELDS.filter(k => k in w).map(k => [k, w[k]]))]);
  words = Object.fromEntries(list); added.push(id);
  for (const n of w.near || []) words[n] = { ...words[n], near: [...new Set([...(words[n].near || []), id])] };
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
// words.json keeps its order: groups, and the words inside each, lead on from one another
const save = (f, all, ids) => writeFileSync(f, '{\n' + ids.map(k => JSON.stringify(k) + ': ' + JSON.stringify(all[k])).join(',\n') + '\n}\n');
if (added.length) { save('words.json', words, Object.keys(words)); save('scenes.json', scenes, Object.keys(scenes).sort()); }
console.log(`ADDED ${added.length}: ${added.join(', ') || '-'}\nSKIPPED ${skipped.length}: ${skipped.join(', ') || '-'}\nTOTAL ${Object.keys(words).length} words, ${Object.keys(scenes).length} scenes`);
