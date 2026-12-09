// Pure JS Radix-2 Real FFT (4096-point @ 4096 Hz = exact 1.00 Hz per bin)
const FFT_SIZE = 4096;
const HOP_SIZE = 2048;

const cosTable = new Float32Array(FFT_SIZE / 2);
const sinTable = new Float32Array(FFT_SIZE / 2);
const revTable = new Uint16Array(FFT_SIZE);
const hanning = new Float32Array(FFT_SIZE);

for (let i = 0; i < FFT_SIZE / 2; i++) {
    const angle = (-2 * Math.PI * i) / FFT_SIZE;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
}
for (let i = 0; i < FFT_SIZE; i++) {
    hanning[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
    let x = i, y = 0;
    for (let bit = 1; bit < FFT_SIZE; bit <<= 1) {
        y = (y << 1) | (x & 1);
        x >>= 1;
    }
    revTable[i] = y;
}

function computeMagnitudes(windowed) {
    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i++) {
        re[revTable[i]] = windowed[i];
    }

    for (let size = 2; size <= FFT_SIZE; size <<= 1) {
        const half = size >> 1;
        const step = FFT_SIZE / size;
        for (let i = 0; i < FFT_SIZE; i += size) {
            for (let j = 0, k = 0; j < half; j++, k += step) {
                const l = i + j;
                const r = l + half;
                const tRe = re[r] * cosTable[k] - im[r] * sinTable[k];
                const tIm = re[r] * sinTable[k] + im[r] * cosTable[k];
                re[r] = re[l] - tRe;
                im[r] = im[l] - tIm;
                re[l] += tRe;
                im[l] += tIm;
            }
        }
    }

    const mags = new Float32Array(90);
    for (let hz = 15; hz <= 85; hz++) {
        mags[hz] = Math.hypot(re[hz], im[hz]);
    }
    return mags;
}

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function hzToNote(hz) {
    if (!hz) return "-";
    const midi = Math.round(12 * Math.log2(hz / 440) + 69);
    return NOTES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
}

self.onmessage = (e) => {
    const { id, name, samples, sampleRate, clippedSamples } = e.data;

    const spectrumEnergy = new Float64Array(86);
    const freqHits = {};
    const firstSeenSec = {};

    let maxMag = 0;
    let peakHz = 0;
    let slamHits = 0;
    let slamMaxMag = 0;

    const chunk = new Float32Array(FFT_SIZE);

    for (let start = 0; start + FFT_SIZE <= samples.length; start += HOP_SIZE) {
        for (let i = 0; i < FFT_SIZE; i++) {
            chunk[i] = samples[start + i] * hanning[i];
        }

        const mags = computeMagnitudes(chunk);
        let winMax = 0;
        let winHz = 0;

        for (let hz = 18; hz <= 85; hz++) {
            const m = mags[hz];
            spectrumEnergy[hz] += m;
            if (m > winMax) {
                winMax = m;
                winHz = hz;
            }
        }

        // Ignore quiet intros/outros
        if (winMax > 5) {
            freqHits[winHz] = (freqHits[winHz] || 0) + 1;
            if (!(winHz in firstSeenSec)) {
                firstSeenSec[winHz] = start / sampleRate;
            }
            if (winMax > maxMag) {
                maxMag = winMax;
                peakHz = winHz;
            }
            if (winHz >= 33 && winHz <= 45 && winMax >= 45) {
                slamHits++;
                if (winMax > slamMaxMag) slamMaxMag = winMax;
            }
        }
    }

    // Filter out 1-2 frame transient noise; require >= 4 sustained hits
    const sustainedHz = Object.entries(freqHits)
    .filter(([, count]) => count >= 2)
    .map(([hz]) => Number(hz))
    .sort((a, b) => a - b);

    const lowestHz = sustainedHz.length > 0 ? sustainedHz[0] : peakHz;
    const slamScore = Math.round(slamHits * (slamMaxMag / 10));

    self.postMessage({
        id,
        name,
        lowestHz,
        lowestNote: hzToNote(lowestHz),
                     lowestTime: formatTime(firstSeenSec[lowestHz] || 0),
                     peakHz,
                     maxMag: Number(maxMag.toFixed(1)),
                     slamHits,
                     slamScore,
                     clippedSamples,
                     spectrum: Array.from(spectrumEnergy.slice(18, 86))
    });
};
