"""
NeoTab Audio Host — WASAPI loopback capture with FFT analysis.
Uses PyAudioWPatch for proper WASAPI loopback support.
Communicates with Chrome extension via native messaging protocol.
"""

import sys
import struct
import json
import numpy as np

# ─── Config ──────────────────────────────────────────────────────────────────────

READ_SIZE = 2048          # samples per read (low latency ~42ms @ 48kHz)
FFT_SIZE = 8192           # FFT window (high freq resolution ~5.9Hz @ 48kHz)
NUM_BINS = 128
FPS = 30
FFT_WINDOW = np.hamming(FFT_SIZE)

BAND_RANGES = {
    'subBass':  (25, 90),
    'bass':     (90, 220),
    'lowMid':   (220, 700),
    'mid':      (700, 2600),
    'presence': (2600, 7000),
    'high':     (7000, 14000),
}

BEAT_THRESHOLD = 1.11
BEAT_MIN_ENERGY = 0.12
BEAT_COOLDOWN = 4

# ─── Native Messaging Protocol ───────────────────────────────────────────────────

def send_message(msg):
    data = json.dumps(msg).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('<I', len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()

def read_message():
    raw = sys.stdin.buffer.read(4)
    if not raw or len(raw) < 4:
        return None
    length = struct.unpack('<I', raw)[0]
    data = sys.stdin.buffer.read(length)
    return json.loads(data.decode('utf-8'))

# ─── Audio Processing ────────────────────────────────────────────────────────────

def hz_to_bin(hz, fft_size, sample_rate):
    return int(hz / sample_rate * fft_size)

def a_weight(hz):
    """IEC 61672:2003 A-weighting — same curve audioMotion uses."""
    f2 = hz * hz
    return (12194**2 * f2**2) / (
        (f2 + 20.6**2) * np.sqrt((f2 + 107.7**2) * (f2 + 737.9**2)) * (f2 + 12194**2)
    )

# Pre-compute A-weighting gains for bin center frequencies
_a_weight_cache = {}

def get_a_weights(num_bins, sample_rate):
    key = (num_bins, sample_rate)
    if key not in _a_weight_cache:
        edges = np.logspace(np.log2(25), np.log2(min(14000, sample_rate // 2)), num_bins + 1, base=2)
        centers = [(edges[i] + edges[i + 1]) / 2 for i in range(num_bins)]
        # Normalize so 1kHz reference = 1.0
        ref = a_weight(1000)
        _a_weight_cache[key] = [a_weight(f) / ref for f in centers]
    return _a_weight_cache[key]

def compute_log_bins(fft_magnitudes, sample_rate, fft_size):
    bins = []
    edges = np.logspace(np.log2(25), np.log2(min(14000, sample_rate // 2)), NUM_BINS + 1, base=2)
    weights = get_a_weights(NUM_BINS, sample_rate)
    for i in range(NUM_BINS):
        lo = max(0, hz_to_bin(edges[i], fft_size, sample_rate))
        hi = min(len(fft_magnitudes), max(lo + 1, hz_to_bin(edges[i + 1], fft_size, sample_rate)))
        if hi <= lo:
            bins.append(0.0)
        else:
            rms = np.sqrt(np.mean(fft_magnitudes[lo:hi] ** 2))
            bins.append(float(rms * weights[i]))
    return bins

def compute_bands(fft_magnitudes, sample_rate, fft_size):
    bands = {}
    for name, (lo_hz, hi_hz) in BAND_RANGES.items():
        lo = max(0, hz_to_bin(lo_hz, fft_size, sample_rate))
        hi = min(len(fft_magnitudes), max(lo + 1, hz_to_bin(hi_hz, fft_size, sample_rate)))
        if hi <= lo:
            bands[name] = 0.0
        else:
            rms = np.sqrt(np.mean(fft_magnitudes[lo:hi] ** 2))
            bands[name] = float(np.power(rms, 0.8))
    return bands

# ─── Main ────────────────────────────────────────────────────────────────────────

def run_capture():
    try:
        import pyaudiowpatch as pyaudio
    except ImportError:
        send_message({'error': 'PyAudioWPatch not installed. Run: pip install PyAudioWPatch numpy'})
        return

    p = pyaudio.PyAudio()

    # Find WASAPI loopback device
    try:
        wasapi_info = p.get_host_api_info_by_type(pyaudio.paWASAPI)
    except OSError:
        send_message({'error': 'WASAPI not available'})
        p.terminate()
        return

    # Get default output device and find its loopback counterpart
    default_output_idx = wasapi_info['defaultOutputDevice']
    default_output = p.get_device_info_by_index(default_output_idx)

    # Find loopback device for the default output
    loopback_device = None
    for i in range(p.get_device_count()):
        dev = p.get_device_info_by_index(i)
        if dev.get('isLoopbackDevice', False) and dev['name'].startswith(default_output['name'].split(' (')[0]):
            loopback_device = dev
            break

    if loopback_device is None:
        # Fallback: try any loopback device
        for i in range(p.get_device_count()):
            dev = p.get_device_info_by_index(i)
            if dev.get('isLoopbackDevice', False):
                loopback_device = dev
                break

    if loopback_device is None:
        send_message({'error': 'No WASAPI loopback device found'})
        p.terminate()
        return

    sample_rate = int(loopback_device['defaultSampleRate'])
    channels = loopback_device['maxInputChannels']

    send_message({'status': 'connected', 'device': loopback_device['name']})

    # State
    prev_beat_energy = 0.0
    beat_cooldown = 0
    smooth_bins = np.zeros(NUM_BINS)
    smooth_bands = {k: 0.0 for k in BAND_RANGES}
    running = True
    ring_buf = np.zeros(FFT_SIZE, dtype=np.float32)  # rolling buffer for overlap FFT

    # Open loopback stream — small reads for low latency
    try:
        stream = p.open(
            format=pyaudio.paFloat32,
            channels=channels,
            rate=sample_rate,
            input=True,
            input_device_index=loopback_device['index'],
            frames_per_buffer=READ_SIZE,
        )
    except Exception as e:
        send_message({'error': f'Failed to open stream: {str(e)}'})
        p.terminate()
        return

    import threading
    import time

    def read_stdin():
        nonlocal running
        while running:
            try:
                msg = read_message()
                if msg is None or msg.get('command') == 'stop':
                    running = False
                    break
            except Exception:
                running = False
                break

    stdin_thread = threading.Thread(target=read_stdin, daemon=True)
    stdin_thread.start()

    frame_interval = 1.0 / FPS
    scale = 180.0

    try:
        while running:
            loop_start = time.perf_counter()

            try:
                raw_data = stream.read(READ_SIZE, exception_on_overflow=False)
            except Exception:
                break

            # Convert to mono
            audio = np.frombuffer(raw_data, dtype=np.float32)
            if channels > 1:
                audio = audio.reshape(-1, channels).mean(axis=1)

            # Roll buffer: shift old data left, append new chunk
            n = len(audio)
            ring_buf[:-n] = ring_buf[n:]
            ring_buf[-n:] = audio

            # FFT over full window — high resolution, low latency
            windowed = ring_buf * FFT_WINDOW
            fft = np.abs(np.fft.rfft(windowed)) / FFT_SIZE
            fft_size = FFT_SIZE

            # Log-binned spectrum
            raw_bins = compute_log_bins(fft, sample_rate, fft_size)
            for i in range(NUM_BINS):
                # Asymmetric smoothing: fast attack, moderate release
                delta = raw_bins[i] - smooth_bins[i]
                smooth_bins[i] += delta * (0.65 if delta > 0 else 0.25)

            # Bands
            raw_bands = compute_bands(fft, sample_rate, fft_size)
            lerp_rates = {'subBass': 0.28, 'bass': 0.28, 'lowMid': 0.18, 'mid': 0.18, 'presence': 0.14, 'high': 0.14}
            for k in raw_bands:
                smooth_bands[k] += (raw_bands[k] - smooth_bands[k]) * lerp_rates[k]

            # Beat detection
            beat_energy = smooth_bands['subBass'] * 0.56 + smooth_bands['bass'] * 0.32 + smooth_bands['lowMid'] * 0.12
            is_beat = False
            if beat_cooldown <= 0 and beat_energy > prev_beat_energy * BEAT_THRESHOLD and beat_energy > BEAT_MIN_ENERGY:
                is_beat = True
                beat_cooldown = BEAT_COOLDOWN
            beat_cooldown = max(0, beat_cooldown - 1)
            prev_beat_energy = beat_energy

            # Scale — JS side handles linearBoost (val^0.25)
            scaled_bins = [round(min(1.0, v * scale), 4) for v in smooth_bins]

            try:
                send_message({
                    'bins': scaled_bins,
                    'bands': {k: round(min(1.0, v * scale), 4) for k, v in smooth_bands.items()},
                    'beat': is_beat,
                })
            except (BrokenPipeError, OSError):
                running = False
                break

            # Throttle to target FPS
            elapsed = time.perf_counter() - loop_start
            sleep_time = frame_interval - elapsed
            if sleep_time > 0:
                time.sleep(sleep_time)

    except Exception as e:
        try:
            send_message({'error': f'Capture loop failed: {str(e)}'})
        except:
            pass
    finally:
        stream.stop_stream()
        stream.close()
        p.terminate()

if __name__ == '__main__':
    run_capture()
