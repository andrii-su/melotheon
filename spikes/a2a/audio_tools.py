"""Spike helpers for CI: MP3 <-> WAV, mixing, and MP3 encoding (soundfile + numpy)."""
import sys

import numpy as np
import soundfile as sf


def normalise(data: np.ndarray, peak_db: float = -1.0) -> np.ndarray:
    return data / max(1e-9, float(np.abs(data).max())) * 10 ** (peak_db / 20)


def resample(data: np.ndarray, rate: int, target: int) -> np.ndarray:
    """Linear-interpolation resampling: good enough for listening comparisons."""
    if rate == target:
        return data
    length = int(round(len(data) * target / rate))
    positions = np.linspace(0, len(data) - 1, length)
    return np.stack([np.interp(positions, np.arange(len(data)), data[:, c]) for c in range(data.shape[1])], axis=1)


def main() -> None:
    command, *args = sys.argv[1:]
    if command == "wav":  # wav IN.mp3 OUT.wav: 48 kHz model input (audio.cpp resamples only with libsoxr)
        import soxr

        data, rate = sf.read(args[0], always_2d=True)
        sf.write(args[1], soxr.resample(data, rate, 48000, quality="VHQ"), 48000, subtype="PCM_16")
    elif command == "mp3":  # mp3 IN.wav OUT.mp3
        data, rate = sf.read(args[0], always_2d=True)
        sf.write(args[1], normalise(data), rate, format="MP3", subtype="MPEG_LAYER_III", compression_level=0.45)
    elif command == "mix":  # mix MELODY ACCOMPANIMENT OUT.wav: equal-loudness sum at the accompaniment's rate
        melody, melody_rate = sf.read(args[0], always_2d=True)
        accompaniment, rate = sf.read(args[1], always_2d=True)
        melody = resample(melody, melody_rate, rate)
        length = min(len(melody), len(accompaniment))
        rms = lambda x: float(np.sqrt(np.mean(x**2))) or 1.0
        mixed = melody[:length] / rms(melody[:length]) + accompaniment[:length] / rms(accompaniment[:length])
        sf.write(args[2], normalise(mixed), rate, subtype="PCM_16")
    elif command == "compare":  # compare DRAFT OUTPUT BPM: how much of the draft survives
        draft, draft_rate = sf.read(args[0], always_2d=True)
        output, rate = sf.read(args[1], always_2d=True)
        draft = resample(draft, draft_rate, rate).mean(axis=1)
        output = output.mean(axis=1)
        length = min(len(draft), len(output))
        print("\t".join(f"{key}={value:.2f}" for key, value in compare(draft[:length], output[:length], rate, float(args[2])).items()))
    else:
        raise SystemExit(f"unknown command {command}")


HOP = 512


def onset_envelope(mono: np.ndarray) -> np.ndarray:
    frames = len(mono) // HOP
    energy = np.array([np.sum(mono[i * HOP:(i + 1) * HOP] ** 2) for i in range(frames)])
    return np.maximum(0, np.diff(np.log1p(energy * 1000)))


def chroma(mono: np.ndarray, rate: int, size: int = 8192) -> np.ndarray:
    """Pitch-class energy per frame (55 Hz - 2 kHz), each frame normalised."""
    window = np.hanning(size)
    freqs = np.fft.rfftfreq(size, 1 / rate)
    band = (freqs >= 55) & (freqs <= 2000)
    classes = np.round(12 * np.log2(freqs[band] / 440)).astype(int) % 12
    frames = []
    for start in range(0, len(mono) - size, size // 2):
        spectrum = np.abs(np.fft.rfft(mono[start:start + size] * window))[band]
        profile = np.bincount(classes, weights=spectrum, minlength=12)
        frames.append(profile / (np.linalg.norm(profile) or 1))
    return np.array(frames)


def compare(draft: np.ndarray, output: np.ndarray, rate: int, bpm: float) -> dict[str, float]:
    """Rhythm: best onset-envelope correlation within +-100 ms. Harmony: mean
    per-frame chroma cosine and the cosine of the whole-clip key profiles.
    Beat: autocorrelation of the output's onsets at the draft's beat lag,
    relative to its strongest lag (1 = the draft tempo is the main pulse)."""
    a, b = onset_envelope(draft), onset_envelope(output)
    max_lag = int(0.1 * rate / HOP)
    pearson = lambda x, y: float(np.corrcoef(x, y)[0, 1]) if np.std(x) > 0 and np.std(y) > 0 else 0.0
    rhythm = max(pearson(a[max(0, k):len(a) + min(0, k)], b[max(0, -k):len(b) - max(0, k)]) for k in range(-max_lag, max_lag + 1))
    ca, cb = chroma(draft, rate), chroma(output, rate)
    frames = min(len(ca), len(cb))
    harmony = float(np.mean(np.sum(ca[:frames] * cb[:frames], axis=1)))
    ka, kb = ca.sum(axis=0), cb.sum(axis=0)
    key = float(ka @ kb / (np.linalg.norm(ka) * np.linalg.norm(kb)))
    centred = b - b.mean()
    corr = np.correlate(centred, centred, mode="full")[len(centred) - 1:]
    fps = rate / HOP
    lag = int(round(fps * 60 / bpm))
    window = corr[max(1, lag - 2):lag + 3].max()
    search = corr[int(fps * 60 / 220):int(fps * 60 / 50)]
    beat = float(window / search.max()) if search.max() > 0 else 0.0
    return {"rhythm": rhythm, "harmony": harmony, "key": key, "beat_at_bpm": beat}


if __name__ == "__main__":
    main()
