// Plays the launch: two recordings of Artemis II by NASA's microphones, as loops, at the level, side and pitch that
// src/launch-sound.mjs works out for the camera's place. Nothing is fetched before the visitor's first click, without
// which browsers play nothing.
import { BEACH_RATE, createHearing, ears, farPart, highestTone } from './launch-sound.mjs';

const FILES = ['sounds/launch/near.mp3', 'sounds/launch/far.mp3'], SPOILED = 0.5;     // seconds at both ends of a file, outside its loop
const EVERY_MS = 50, SOFT = 0.04;

/** place: the rocket's way, m, by seconds from the liftoff. button: turns the sound on and off. */
export function createLaunchSound(place, button) {
    const hear = createHearing(place), Context = window.AudioContext || window.webkitAudioContext;
    let context = null, wanted = true, voices = null, nodes = null, last = -Infinity, near = false;

    function show() { button.setAttribute('aria-pressed', String(Boolean(wanted && context && context.state === 'running'))); }
    function build() {
        const merge = context.createChannelMerger(2), tone = context.createBiquadFilter(), whole = context.createGain();
        tone.type = 'lowpass';
        whole.gain.value = 0;
        tone.connect(whole);
        const ear = [0, 1].map(function (channel) {
            const gain = context.createGain(), delay = context.createDelay(0.01);
            whole.connect(gain);
            gain.connect(delay);
            delay.connect(merge, 0, channel);
            return { gain: gain.gain, delay: delay.delayTime };
        });
        merge.connect(context.destination);
        nodes = { tone: tone.frequency, whole: whole.gain, ears: ear };
        Promise.all(FILES.map(function (file) {
            return fetch(file).then(function (response) {
                if (!response.ok) throw new Error(file + ': HTTP ' + response.status);
                return response.arrayBuffer();
            }).then(function (bytes) { return new Promise(function (done, failed) { context.decodeAudioData(bytes, done, failed); }); });
        })).then(function (buffers) {
            voices = buffers.map(function (buffer) {
                const source = context.createBufferSource(), gain = context.createGain();
                source.buffer = buffer;
                source.loop = true;
                source.loopStart = SPOILED;
                source.loopEnd = buffer.duration - SPOILED;
                gain.gain.value = 0;
                source.connect(gain);
                gain.connect(tone);
                source.start(0, SPOILED);
                return { rate: source.playbackRate, gain: gain.gain };
            });
        }).catch(function (error) { console.warn('Launch sound not loaded: ' + error.message); });
    }
    /** From a click or a key: browsers allow sound only then. */
    function wake() {
        if (!wanted || !near || !Context) return;
        if (!context) { context = new Context(); context.onstatechange = show; build(); }
        if (context.state !== 'running') context.resume().then(show, show);
    }
    ['pointerdown', 'keydown'].forEach(function (type) {
        document.addEventListener(type, function (event) { if (!button.contains(event.target)) wake(); }, { passive: true });
    });
    button.addEventListener('click', function () {
        const on = button.getAttribute('aria-pressed') === 'true';
        wanted = !on;
        if (on) context.suspend().then(show, show); else wake();
    });
    // No frames are drawn in a hidden page, so nothing would lower the sound there.
    document.addEventListener('visibilitychange', function () {
        if (!context || !wanted) return;
        if (document.hidden) context.suspend(); else context.resume();
    });
    show();

    return {
        /** Once a frame. seconds: from the liftoff; ear: { place, right } in the pad's axes, or null away from the launch; still: the clock stands. */
        update: function (seconds, ear, riding, still) {
            near = ear !== null;
            const now = performance.now();
            if (!voices || context.state !== 'running' || now - last < EVERY_MS) return;
            last = now;
            const heard = near && !still ? hear(seconds, ear.place, riding) : null;
            const to = function (parameter, value) { parameter.setTargetAtTime(value, context.currentTime, SOFT); };
            to(nodes.whole, heard ? heard.gain : 0);
            if (!heard) return;
            const far = farPart(heard.km), side = ears(heard.from, ear.right);
            to(voices[0].gain, Math.cos(far * Math.PI / 2));
            to(voices[1].gain, Math.sin(far * Math.PI / 2));
            to(voices[0].rate, heard.rate);
            to(voices[1].rate, Math.min(1.5, heard.rate / BEACH_RATE));
            to(nodes.tone, Math.min(highestTone(heard.km), context.sampleRate / 2));
            [[side.left, side.leftDelay], [side.right, side.rightDelay]].forEach(function (one, i) { to(nodes.ears[i].gain, one[0]); to(nodes.ears[i].delay, one[1]); });
        }
    };
}
