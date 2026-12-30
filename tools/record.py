"""Records what has no recording yet: words, their sentences, and the listening lines. Free, runs on this computer.
   python tools/record.py --models=/path/to/models [--voice=af_heart]
Run in this folder. Needs Python 3.12 with kokoro-onnx, misaki[en], soundfile, and ffmpeg; the models folder holds kokoro-v1.0.onnx and voices-v1.0.bin.
audio/index.json says which text each file speaks. A changed text, or another --voice, is recorded again. Without --voice it keeps the one in the index.
A word the sound dictionary lacks stops the run: put its sounds in tools/sounds.json."""
import json, os, subprocess, sys
import numpy as np
from kokoro_onnx import Kokoro
from misaki import en
opt = dict(a[2:].split('=', 1) for a in sys.argv[1:])
load = lambda f, none=None: json.load(open(f)) if os.path.exists(f) else none
index = load('audio/index.json', {'voice': '', 'clips': {}})
voice = opt.get('voice') or index['voice'] or sys.exit('no --voice given yet')
if voice != index['voice']: index = {'voice': voice, 'clips': {}}
plain = lambda s: s.replace('[', '').replace(']', '')
want = {}  # file: (text, its sounds if written by hand, speed)
for i, w in load('words.json').items():
    want['w/' + i] = (w['word'], None, .9)
    want['s/' + i] = (plain(w['sentence']), None, 1.0)
for i, l in load('listening.json', {}).items(): want['l/' + i] = (plain(l['text']), l['say'], float(opt.get('fast', 1.1)))
todo = {k: v for k, v in want.items() if index['clips'].get(k) != v[0] or not os.path.exists(f'audio/{k}.mp3')}
g2p, fix = en.G2P(trf=False, british=False, fallback=None), load('tools/sounds.json', {})
def sounds(t):
    for a, b in fix.items(): t = t.replace(a, f'[{a}](/{b}/)')
    return g2p(t)[0]
ph = {k: v[1] or sounds(v[0] + ('.' if k[0] == 'w' else '')) for k, v in todo.items()}
bad = [f'{k}: {p}' for k, p in ph.items() if '❓' in p or not p]
if bad: sys.exit('NOTHING RECORDED, no sounds for:\n' + '\n'.join(bad))
kok, SR = Kokoro(opt['models'] + '/kokoro-v1.0.onnx', opt['models'] + '/voices-v1.0.bin'), 24000
for d in 'wsl': os.makedirs('audio/' + d, exist_ok=True)
for k, (text, _, speed) in todo.items():
    x, _ = kok.create(ph[k], voice=voice, speed=speed, is_phonemes=True)
    loud = np.where(np.abs(x) > .003)[0]
    x = x[max(0, loud[0] - int(.03 * SR)):loud[-1] + int(.15 * SR)]
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', 'loudnorm=I=-17:TP=-1.5',
                    '-ar', str(SR), '-c:a', 'libmp3lame', '-b:a', '40k', f'audio/{k}.mp3'], input=x.astype('f4').tobytes(), check=True)
    index['clips'][k] = text
index['clips'] = {k: index['clips'][k] for k in want}  # a removed word leaves the index; its file stays
with open('audio/index.json', 'w') as f: f.write(json.dumps({'voice': voice, 'clips': {}}, ensure_ascii=False)[:-2] + '\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v, ensure_ascii=False) for k, v in index['clips'].items()) + '\n}}\n')
print(f'{voice}: recorded {len(todo)}, {len(want)} in all')
