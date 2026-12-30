// Adds words or listening lines. Run in this folder:  node tools/add.mjs /path/to/new.json
// new.json: { "words": { "<id>": {...} }, "listening": { "<id>": {...} } }, either part alone is fine.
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
const fresh = load(file), lines = load('listening.json');
let words = load('words.json');
for (const k of Object.keys(fresh)) if (!['words', 'listening'].includes(k)) stop(`unknown part "${k}"`);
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
for (const [id, l] of Object.entries(fresh.listening || {})) {
  const bad = why => stop(`line ${id}: ${why}`), keys = ['text', 'like', 'why', 'zh', 'say', 'added'], right = String(l?.text).replace(/[\[\]]/g, '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad('the id must look like backs-it-up');
  for (const k of keys) if (!text(l, k)) bad(`"${k}" is missing or empty`);
  for (const k of Object.keys(l)) if (![...keys, 'wrong'].includes(k)) bad(`unknown field "${k}"`);
  if (!/^[^\[\]]*\[[^\[\]]+\][^\[\]]*$/.test(l.text)) bad('the text needs exactly one [part that gets missed]');
  if (!Array.isArray(l.wrong) || l.wrong.length !== 2 || new Set([right, ...l.wrong]).size !== 3 || l.wrong.some(x => typeof x !== 'string' || !x.trim() || /[\[\]]/.test(x))) bad('"wrong" needs two other sentences');
  if (!dayOk(l.added)) bad(`added "${l.added}"`);
  if (id in lines) { skipped.push(`line ${id}`); continue; }
  lines[id] = l; added.push(`line ${id}`);
}
// words.json keeps its order: groups, and the words inside each, lead on from one another
const save = (f, all, ids) => writeFileSync(f, '{\n' + ids.map(k => JSON.stringify(k) + ': ' + JSON.stringify(all[k])).join(',\n') + '\n}\n');
if (added.length) { save('words.json', words, Object.keys(words)); save('listening.json', lines, Object.keys(lines)); }
console.log(`ADDED ${added.length}: ${added.join(', ') || '-'}\nSKIPPED ${skipped.length}: ${skipped.join(', ') || '-'}\nTOTAL ${Object.keys(words).length} words, ${Object.keys(lines).length} listening lines`);
