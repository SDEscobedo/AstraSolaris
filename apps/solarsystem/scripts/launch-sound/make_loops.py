"""Cuts the two loops of the Artemis II launch sound from NASA's microphone recordings (docs/launch-pad.md, "Sound").

  python3 make_loops.py <folder with Pad_CS1.mp3, Pad_CS6.mp3, South_Beach.mp3> <app/sounds/launch>

The recordings are KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_<name> on images.nasa.gov (128k.mp3). Their slow
changes of level are taken out: the page works the level out for each place. Needs ffmpeg and numpy.
"""
import subprocess
import sys
import numpy as np

RATE, FADE = 44100, 2.0
# Seconds of the recordings with the full roar of the boosters, without voices.
LOOPS = {'near': [('Pad_CS1', 470.8, 483.0), ('Pad_CS6', 463.4, 475.2)], 'far': [('South_Beach', 500.0, 549.0)]}
LEVEL, HIGHPASS = 0.17, 25      # rms of full scale, Hz


def cut(folder, name, start, end):
    # The two channels are the same microphone.
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(start), '-t', str(end - start), '-i', f'{folder}/{name}.mp3', '-af', f'pan=mono|c0=c0,highpass=f={HIGHPASS}',
                          '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(float)
    n = int(1.5 * RATE)
    total = np.concatenate([[0], np.cumsum(np.pad(x * x, n // 2, mode='reflect'))])
    power = ((total[n:] - total[:-n]) / n)[:len(x)]
    return LEVEL * x / np.sqrt(power)


def join(a, b):
    """b after a, over FADE seconds, at even power."""
    n = int(FADE * RATE)
    t = np.linspace(0, np.pi / 2, n)
    return np.concatenate([a[:-n], a[-n:] * np.cos(t) + b[:n] * np.sin(t), b[n:]])


for name, parts in LOOPS.items():
    pieces = [cut(sys.argv[1], *p) for p in parts]
    whole = pieces[0]
    for p in pieces[1:]:
        whole = join(whole, p)
    # The end runs into the beginning.
    n = int(FADE * RATE)
    t = np.linspace(0, np.pi / 2, n)
    loop = np.concatenate([whole[-n:] * np.cos(t) + whole[:n] * np.sin(t), whole[n:-n]])
    # Half a second of the loop before and after it, which the coder may spoil.
    pad = RATE // 2
    out = np.tanh(np.concatenate([loop[-pad:], loop, loop[:pad]]))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-b:a', '96k', f'{sys.argv[2]}/{name}.mp3'],
                   input=out.astype(np.float32).tobytes(), check=True)
    print(name, f'loop {len(loop) / RATE:.3f} s', f'peak {abs(out).max():.2f}')
