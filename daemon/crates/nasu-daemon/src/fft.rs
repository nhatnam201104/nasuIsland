use std::collections::VecDeque;
use std::f64::consts::PI;
use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use nasu_protocol::{FftFrame, FFT_BAND_COUNT};

pub const FFT_WINDOW_SIZE: usize = 256;
pub const DEFAULT_FFT_ATTACK: f64 = 0.65;
pub const DEFAULT_FFT_RELEASE: f64 = 0.25;

pub trait AudioCaptureSource: Send + Sync {
    fn capture_pcm(&self, sample_count: usize) -> Option<Vec<f32>>;
    fn stop(&self) {}
}

pub fn hann_window(size: usize) -> Vec<f64> {
    if size <= 1 {
        return vec![1.0; size];
    }
    let denom = (size - 1) as f64;
    (0..size)
        .map(|i| 0.5 * (1.0 - (2.0 * PI * (i as f64) / denom).cos()))
        .collect()
}

pub fn compute_fft_magnitudes(real_input: &[f64]) -> Vec<f64> {
    let n = real_input.len();
    debug_assert!(n.is_power_of_two() && n >= 2);

    let mut re = vec![0.0; n];
    let mut im = vec![0.0; n];
    let bits = n.trailing_zeros();

    for i in 0..n {
        let rev = i.reverse_bits() >> (usize::BITS - bits);
        let val = real_input[i];
        re[rev] = if val.is_finite() { val } else { 0.0 };
    }

    let mut size = 2;
    while size <= n {
        let half = size / 2;
        let angle_step = -2.0 * PI / (size as f64);
        let mut start = 0;
        while start < n {
            for k in 0..half {
                let angle = angle_step * (k as f64);
                let wr = angle.cos();
                let wi = angle.sin();
                let idx_even = start + k;
                let idx_odd = start + k + half;
                let tr = wr * re[idx_odd] - wi * im[idx_odd];
                let ti = wr * im[idx_odd] + wi * re[idx_odd];
                re[idx_odd] = re[idx_even] - tr;
                im[idx_odd] = im[idx_even] - ti;
                re[idx_even] += tr;
                im[idx_even] += ti;
            }
            start += size;
        }
        size *= 2;
    }

    let half_n = n / 2;
    let scale = 2.0 / (n as f64);
    (0..half_n)
        .map(|k| (re[k] * re[k] + im[k] * im[k]).sqrt() * scale)
        .collect()
}

pub fn compute_log_bands(samples: &[f32]) -> [f64; FFT_BAND_COUNT] {
    let mut windowed = vec![0.0; FFT_WINDOW_SIZE];
    let window = hann_window(FFT_WINDOW_SIZE);
    let offset = samples.len().saturating_sub(FFT_WINDOW_SIZE);
    let slice = &samples[offset..];
    for (idx, sample) in slice.iter().enumerate() {
        let v = f64::from(*sample);
        if v.is_finite() {
            windowed[idx] = v.clamp(-1.0, 1.0) * window[idx];
        }
    }

    let magnitudes = compute_fft_magnitudes(&windowed);
    let max_bin = magnitudes.len().saturating_sub(1).max(1);
    let min_freq_bin = 1.0_f64;
    let max_freq_bin = max_bin as f64;
    let ratio = max_freq_bin / min_freq_bin;

    let mut bands = [0.0; FFT_BAND_COUNT];
    for (band_idx, slot) in bands.iter_mut().enumerate() {
        let t0 = (band_idx as f64) / (FFT_BAND_COUNT as f64);
        let t1 = ((band_idx + 1) as f64) / (FFT_BAND_COUNT as f64);
        let start_bin = (min_freq_bin * ratio.powf(t0)).floor() as usize;
        let end_bin = (min_freq_bin * ratio.powf(t1)).ceil() as usize;
        let lo = start_bin.clamp(1, max_bin);
        let hi = end_bin.max(lo + 1).min(magnitudes.len());

        let mut energy_sum = 0.0;
        let mut count = 0usize;
        for mag in &magnitudes[lo..hi] {
            if mag.is_finite() {
                energy_sum += mag * mag;
                count += 1;
            }
        }
        let rms = if count > 0 {
            (energy_sum / (count as f64)).sqrt()
        } else {
            0.0
        };
        let normalized = if rms <= 1e-6 {
            0.0
        } else {
            let db = 20.0 * rms.log10();
            ((db + 60.0) / 60.0).clamp(0.0, 1.0)
        };
        *slot = if normalized.is_finite() {
            normalized.clamp(0.0, 1.0)
        } else {
            0.0
        };
    }

    bands
}

#[derive(Debug, Clone)]
pub struct FftAnalyzer {
    attack: f64,
    release: f64,
    prev_bands: [f64; FFT_BAND_COUNT],
}

impl Default for FftAnalyzer {
    fn default() -> Self {
        Self::new(DEFAULT_FFT_ATTACK, DEFAULT_FFT_RELEASE)
    }
}

impl FftAnalyzer {
    pub fn new(attack: f64, release: f64) -> Self {
        Self {
            attack: attack.clamp(0.01, 1.0),
            release: release.clamp(0.01, 1.0),
            prev_bands: [0.0; FFT_BAND_COUNT],
        }
    }

    pub fn process_pcm(&mut self, samples: &[f32], timestamp_ms: u64) -> FftFrame {
        let raw = compute_log_bands(samples);
        self.apply_ema(&raw, timestamp_ms)
    }

    pub fn decay_silence(&mut self, timestamp_ms: u64) -> FftFrame {
        let zeros = [0.0; FFT_BAND_COUNT];
        self.apply_ema(&zeros, timestamp_ms)
    }

    fn apply_ema(&mut self, raw: &[f64; FFT_BAND_COUNT], timestamp_ms: u64) -> FftFrame {
        let mut out = [0.0; FFT_BAND_COUNT];
        for i in 0..FFT_BAND_COUNT {
            let target = if raw[i].is_finite() {
                raw[i].clamp(0.0, 1.0)
            } else {
                0.0
            };
            let prev = self.prev_bands[i];
            let alpha = if target >= prev {
                self.attack
            } else {
                self.release
            };
            let next = (prev + alpha * (target - prev)).clamp(0.0, 1.0);
            let clean = if next < 1e-4 { 0.0 } else { next };
            self.prev_bands[i] = clean;
            out[i] = clean;
        }
        FftFrame {
            timestamp_ms,
            bands: out,
        }
    }
}

struct PipeWireRunner {
    running: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
    reader_thread: Option<JoinHandle<()>>,
}

pub struct PipeWireCaptureSource {
    buffer: Arc<Mutex<VecDeque<f32>>>,
    runner: Mutex<Option<PipeWireRunner>>,
}

impl Default for PipeWireCaptureSource {
    fn default() -> Self {
        Self::new()
    }
}

impl PipeWireCaptureSource {
    pub fn new() -> Self {
        Self {
            buffer: Arc::new(Mutex::new(VecDeque::with_capacity(FFT_WINDOW_SIZE * 4))),
            runner: Mutex::new(None),
        }
    }

    fn ensure_started(&self) {
        let Ok(mut guard) = self.runner.lock() else {
            return;
        };
        if guard.is_some() {
            return;
        }
        let child_res = Command::new("pw-cat")
            .args([
                "--record",
                "--raw",
                "--format=f32",
                "--rate=48000",
                "--channels=1",
                "-",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn();
        let Ok(mut child) = child_res else {
            return;
        };
        let Some(mut stdout) = child.stdout.take() else {
            let _ = child.kill();
            let _ = child.wait();
            return;
        };

        let running = Arc::new(AtomicBool::new(true));
        let running_clone = running.clone();
        let buffer_clone = self.buffer.clone();
        let child_slot = Arc::new(Mutex::new(Some(child)));

        let reader_thread = thread::spawn(move || {
            let mut raw_buf = [0u8; FFT_WINDOW_SIZE * 4];
            while running_clone.load(Ordering::Relaxed) {
                match stdout.read(&mut raw_buf) {
                    Ok(0) | Err(_) => break,
                    Ok(bytes_read) => {
                        let sample_count = bytes_read / 4;
                        if let Ok(mut ring) = buffer_clone.lock() {
                            for chunk in raw_buf[..sample_count * 4].chunks_exact(4) {
                                let sample =
                                    f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
                                if ring.len() >= FFT_WINDOW_SIZE * 4 {
                                    ring.pop_front();
                                }
                                ring.push_back(sample);
                            }
                        }
                    }
                }
            }
        });

        *guard = Some(PipeWireRunner {
            running,
            child: child_slot,
            reader_thread: Some(reader_thread),
        });
    }
}

impl AudioCaptureSource for PipeWireCaptureSource {
    fn capture_pcm(&self, sample_count: usize) -> Option<Vec<f32>> {
        self.ensure_started();
        let ring = self.buffer.lock().ok()?;
        if ring.is_empty() {
            return None;
        }
        let take = sample_count.min(ring.len());
        let start = ring.len() - take;
        Some(ring.iter().skip(start).copied().collect())
    }

    fn stop(&self) {
        let runner = self.runner.lock().ok().and_then(|mut g| g.take());
        if let Some(mut r) = runner {
            r.running.store(false, Ordering::SeqCst);
            if let Ok(mut child_guard) = r.child.lock() {
                if let Some(mut child) = child_guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            if let Some(handle) = r.reader_thread.take() {
                let _ = handle.join();
            }
        }
        if let Ok(mut ring) = self.buffer.lock() {
            ring.clear();
        }
    }
}

impl Drop for PipeWireCaptureSource {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Debug, Clone)]
pub struct SyntheticCaptureSource {
    frequency_hz: f64,
    sample_rate_hz: f64,
    amplitude: f64,
}

impl SyntheticCaptureSource {
    pub fn sine(frequency_hz: f64, amplitude: f64) -> Self {
        Self {
            frequency_hz,
            sample_rate_hz: 48_000.0,
            amplitude,
        }
    }
}

impl AudioCaptureSource for SyntheticCaptureSource {
    fn capture_pcm(&self, sample_count: usize) -> Option<Vec<f32>> {
        let mut out = Vec::with_capacity(sample_count);
        for i in 0..sample_count {
            let t = (i as f64) / self.sample_rate_hz;
            let sample = self.amplitude * (2.0 * PI * self.frequency_hz * t).sin();
            out.push(sample as f32);
        }
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hann_window_has_zero_endpoints_and_unit_center() {
        let w = hann_window(FFT_WINDOW_SIZE);
        assert_eq!(w.len(), FFT_WINDOW_SIZE);
        assert!(w[0].abs() < 1e-12);
        assert!(w[FFT_WINDOW_SIZE - 1].abs() < 1e-12);
        assert!(w[FFT_WINDOW_SIZE / 2] > 0.99);
    }

    #[test]
    fn silence_and_extreme_inputs_stay_clamped_in_unit_interval() {
        let silence = vec![0.0_f32; FFT_WINDOW_SIZE];
        let silent_bands = compute_log_bands(&silence);
        assert_eq!(silent_bands, [0.0; FFT_BAND_COUNT]);

        let mut noisy = vec![f32::NAN; FFT_WINDOW_SIZE];
        for (idx, val) in noisy.iter_mut().enumerate() {
            if idx % 2 == 0 {
                *val = 1000.0;
            }
        }
        let bands = compute_log_bands(&noisy);
        for b in bands {
            assert!(b.is_finite());
            assert!((0.0..=1.0).contains(&b));
        }
    }

    #[test]
    fn distinguishes_low_and_high_frequency_tones_and_applies_ema() {
        let low_src = SyntheticCaptureSource::sine(400.0, 0.9);
        let high_src = SyntheticCaptureSource::sine(12_000.0, 0.9);

        let low_bands = compute_log_bands(&low_src.capture_pcm(FFT_WINDOW_SIZE).unwrap());
        let high_bands = compute_log_bands(&high_src.capture_pcm(FFT_WINDOW_SIZE).unwrap());

        let low_energy_lower: f64 = low_bands[..6].iter().sum();
        let low_energy_upper: f64 = low_bands[10..].iter().sum();
        assert!(low_energy_lower > low_energy_upper);

        let high_energy_upper: f64 = high_bands[10..].iter().sum();
        let high_energy_lower: f64 = high_bands[..6].iter().sum();
        assert!(high_energy_upper > high_energy_lower);

        let mut analyzer = FftAnalyzer::new(0.7, 0.2);
        let f1 = analyzer.process_pcm(&low_src.capture_pcm(FFT_WINDOW_SIZE).unwrap(), 100);
        let peak1 = f1.bands.iter().copied().fold(0.0_f64, f64::max);
        assert!(peak1 > 0.2);

        let f2 = analyzer.decay_silence(150);
        let peak2 = f2.bands.iter().copied().fold(0.0_f64, f64::max);
        assert!(peak2 < peak1);
        assert!(peak2 > 0.0);
    }
}
