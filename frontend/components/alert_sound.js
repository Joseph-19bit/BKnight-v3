/** Âm báo tạo bằng Web Audio, không cần tệp âm thanh hay mạng. Không có giọng đọc: người đang nằm dưới sàn không phải trả lời máy. */
const KEY = 'bknight_sound';
let context, playing = '', timer;
export const sound = {
  get on() { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } },
  set on(value) { try { localStorage.setItem(KEY, value ? 'on' : 'off'); } catch { /* trình duyệt chặn lưu: chỉ nhớ tới khi đóng trang */ } if (value) this.unlock(); else this.stop(); },
  /** Trình duyệt chỉ cho phát tiếng sau khi người dùng đã chạm vào trang. */
  unlock() { try { context ||= new (window.AudioContext || window.webkitAudioContext)(); if (context.state === 'suspended') void context.resume().catch(() => {}); } catch { /* máy không có loa */ } },
  get ready() { return context?.state === 'running'; },
  tone(notes, gap = 0.22) {
    if (!this.on || !this.ready) return;
    notes.forEach((f, i) => {
      const o = context.createOscillator(), g = context.createGain(), t = context.currentTime + i * gap;
      o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + gap * 0.95);
      o.connect(g).connect(context.destination); o.start(t); o.stop(t + gap);
    });
  },
  stop() { clearInterval(timer); timer = null; playing = ''; },
  /** 'count' lúc đếm ngược, 'alarm' khi có cảnh báo chưa ai nhận, '' thì im. */
  follow(kind) {
    if (kind === playing) return;
    this.stop(); playing = kind; if (!kind) return;
    const ring = kind === 'count' ? () => this.tone([660, 880]) : () => this.tone([988, 740, 988, 740], 0.18);
    ring(); timer = setInterval(ring, kind === 'count' ? 1500 : 2500);
  }
};
