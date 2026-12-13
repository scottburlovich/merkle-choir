"""Fetch the samples in manifest.json from their pinned, CC0-licensed sources (git commits, or zip
archives checked against a SHA-256),
trim and encode them for the web, and write web/samples/index.js.

  docker compose run --rm samples

Each file: leading silence trimmed (so hits land on the beat), cut to the instrument's length with a
short fade, normalised (pitched notes to equal loudness, hits to -1 dBFS peak), mono 44.1 kHz MP3. For pitched instruments the fundamental is
measured and compared with the file's note name: libraries disagree on octave numbering, so an
instrument whose samples consistently measure an octave away from their names is renamed to match.
"""
import json
import math
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import hashlib
import zipfile

import numpy as np

SR = 44100
NOTES = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def midi(n):
    m = re.fullmatch(r'([A-G])(#?)(-?\d)', n)
    return 12 * (int(m[3]) + 1) + NOTES[m[1]] + (1 if m[2] else 0)


def name(m):
    return f'{NAMES[m % 12]}{m // 12 - 1}'


def fetch(src, path, cache):
    if 'file' in src:  # a file committed beside this tool (its source cannot be fetched again), pinned by its SHA-256
        local = os.path.join(os.path.dirname(os.path.abspath(__file__)), src['file'])
        if hashlib.sha256(open(local, 'rb').read()).hexdigest() != src['sha256']:
            raise ValueError(f"{src['file']}: SHA-256 does not match the manifest")
        return local
    if 'url' in src:  # a file (or a zip archive of them) at a fixed URL, pinned by its SHA-256
        arc = os.path.join(cache, src['sha256'] + os.path.splitext(src['url'])[1])
        if not os.path.exists(arc):
            req = urllib.request.Request(src['url'], headers={'User-Agent': 'Mozilla/5.0'})  # some hosts refuse urllib's default
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            if hashlib.sha256(data).hexdigest() != src['sha256']:
                raise ValueError(f"{src['url']}: SHA-256 does not match the manifest")
            with open(arc + '.part', 'wb') as f:
                f.write(data)
            os.rename(arc + '.part', arc)
        if not arc.endswith('.zip'):
            return arc
        dest = os.path.join(cache, src['sha256'], path)
        if not os.path.exists(dest):
            zipfile.ZipFile(arc).extract(path, os.path.join(cache, src['sha256']))
        return dest
    dest = os.path.join(cache, src['commit'], path)
    if not os.path.exists(dest):
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        url = f"https://raw.githubusercontent.com/{src['repo']}/{src['commit']}/{urllib.parse.quote(path)}"
        with urllib.request.urlopen(url, timeout=120) as r, open(dest + '.part', 'wb') as f:
            f.write(r.read())
        os.rename(dest + '.part', dest)
    return dest


def load(wav, seconds, start=0, trim=0.02):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', wav, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
        check=True, capture_output=True,
    ).stdout
    x = np.frombuffer(raw, dtype=np.float32)[int(start * SR):]  # start: seconds into the recording to take it from
    if x.size == 0 or not np.any(x):
        raise ValueError(f'{wav}: no audio')
    # Trim leading silence relative to the file's own peak (quiet recordings sit under a fixed dB floor).
    start = int(np.argmax(np.abs(x) > np.max(np.abs(x)) * trim))  # trim: per instrument, past a breathy or scratchy lead-in
    x = x[max(0, start - int(0.001 * SR)): start + int(seconds * SR)].copy()
    fade = min(int(0.25 * SR), len(x) // 4)
    x[len(x) - fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
    return x


def encode(x, out, loudness=False, window=1):
    # Pitched notes: equal loudness over their first second (or `window` seconds) (peak alone lets long-ringing
    # instruments like vibraphone sound ~12 dB hotter than plucks), capped at -1 dBFS peak.
    # One-shot hits: peak-normalised, as their levels are set per hit in the kits.
    peak = float(np.max(np.abs(x))) or 1.0
    gain = 10 ** (-1 / 20) / peak
    if loudness:
        rms = float(np.sqrt(np.mean(x[: int(window * SR)] ** 2))) or 1.0  # window: longer for slow-swelling bowed notes
        gain = min(gain, 10 ** (-20 / 20) / rms)
    y = (x * gain).astype(np.float32)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
         '-codec:a', 'libmp3lame', '-q:a', '6', out],
        input=y.tobytes(), check=True,
    )


def f0(x):
    """Fundamental by normalised autocorrelation over 60 ms-0.5 s; None if unclear."""
    seg = x[int(0.06 * SR): int(0.5 * SR)]
    if len(seg) < 4096:
        return None
    seg = seg - seg.mean()
    n = len(seg)
    spec = np.fft.rfft(seg, 2 * n)
    ac = np.fft.irfft(spec * np.conj(spec))[:n]
    ac /= ac[0] or 1
    lo, hi = int(SR / 4500), int(SR / 30)
    lag = lo + int(np.argmax(ac[lo:hi]))
    if ac[lag] < 0.5:
        return None
    # Prefer the shortest lag nearly as strong (avoids picking a multiple of the period).
    for k in range(2, 6):
        cand = lag // k
        if cand >= lo and ac[cand] > 0.85 * ac[lag]:
            lag = cand
    return SR / lag


def main(manifest_path, out_dir):
    cache = '/cache'
    man = json.load(open(manifest_path))
    index = {}
    total = 0
    for inst, spec in man['instruments'].items():
        src = man['sources'][spec['src']]
        if 'hits' in spec:
            files = []
            for i, h in enumerate(spec['hits']):
                h = h if isinstance(h, dict) else {'path': h}  # a hit may take its own start and length in the file
                x = load(fetch(src, h['path'], cache), h.get('seconds', spec.get('seconds')), h.get('start', spec.get('start', 0)), spec.get('trim', 0.02))
                rel = f'{inst}/{i}.mp3'
                encode(x, os.path.join(out_dir, rel), loudness=spec.get('loudness', False), window=spec.get('window', 1))  # loudness: takes played interchangeably
                files.append(rel)
            index[inst] = {'hits': files}
            print(f'{inst:11} {len(files)} hits')
            continue
        loaded = {}
        offsets = []
        for note, path in spec['notes'].items():
            x = load(fetch(src, path, cache), spec['seconds'], trim=spec.get('trim', 0.02))
            loaded[note] = x
            hz = f0(x)
            if hz:
                offsets.append(12 * math.log2(hz / 440) + 69 - midi(note))
        # Octave correction only if most samples agree on the same whole-octave offset.
        octs = [round(o / 12) for o in offsets if abs(o - 12 * round(o / 12)) < 1]
        shift = 0
        if 'octave' in spec:  # set by hand where the measurement can't decide (inharmonic or very low)
            shift = 12 * spec['octave']
        elif octs:
            best = max(set(octs), key=octs.count)
            if best and octs.count(best) >= 0.6 * len(spec['notes']):
                shift = 12 * best
        notes = {}
        for note, x in loaded.items():
            real = name(midi(note) + shift)
            rel = f"{inst}/{real.replace('#', 's')}.mp3"
            encode(x, os.path.join(out_dir, rel), loudness=True, window=spec.get('window', 1))
            notes[real] = rel
        index[inst] = {'notes': notes}
        detail = ', '.join(f'{o:+.1f}' for o in offsets)
        print(f'{inst:11} {len(notes):2} notes  octave shift {shift // 12:+d}  (measured vs label, semitones: {detail})')
    for root, _, fs in os.walk(out_dir):
        total += sum(os.path.getsize(os.path.join(root, f)) for f in fs if f.endswith('.mp3'))
    with open(os.path.join(out_dir, 'index.js'), 'w') as f:
        f.write('// Generated by tools/samples/fetch.py from tools/samples/manifest.json. Do not edit.\n')
        f.write('// Sources (see NOTICE for licences): ' + '; '.join(f"{s['repo']}@{s['commit'][:7]}" if 'repo' in s else s.get('url') or s['source'] for s in man['sources'].values()) + '\n')
        f.write('export const SAMPLES = ' + json.dumps(index, indent=1) + ';\n')
    print(f'total {total / 1e6:.2f} MB of MP3')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
