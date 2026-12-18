#!/usr/bin/env python3
# make_bgm.py —— 《大领主》背景音乐渲染（程序作曲，无采样素材）
# 三首纯音乐：白天营地（低沉弦乐+古筝+风声）/ 夜晚诡潮（鼓点+低音律动）/ 胜利黎明（古筝琶音+笛子）
# 全部环绕混音（音符尾巴与混响都 wrap 回开头），mp3 循环播放无接缝。
# 产物：assets/bgm/{day,night,dawn}.mp3 + js/bgm.js（base64 内嵌，连接器只能推文本、Pages 免二进制）
import base64, os, subprocess, sys
import numpy as np

SR = 32000
rng = np.random.default_rng(20261218)
ROOT = os.path.join(os.path.dirname(__file__), '..')

def midi(m): return 440.0 * 2 ** ((m - 69) / 12)

class Track:
    def __init__(self, dur):
        self.n = int(dur * SR)
        self.buf = np.zeros((self.n, 2), dtype=np.float64)
    def add(self, sig, start, pan=0.0, gain=1.0):
        # 环绕写入：超出结尾的部分绕回开头，保证循环无缝
        i0 = int(start * SR) % self.n
        idx = (i0 + np.arange(len(sig))) % self.n
        l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
        self.buf[idx, 0] += sig * gain * l
        self.buf[idx, 1] += sig * gain * r
    def reverb(self, mix=0.16, decay=2.4):
        # 环形卷积混响（FFT），尾巴绕回开头
        ir_len = int(decay * SR)
        t = np.arange(ir_len) / SR
        out = self.buf.copy()
        for ch in range(2):
            ir = rng.standard_normal(ir_len) * np.exp(-t * 3.2)
            ir[:int(0.012 * SR)] = 0  # 预延迟
            wet = np.fft.irfft(np.fft.rfft(self.buf[:, ch]) * np.fft.rfft(ir, self.n), self.n)
            wet *= mix / (np.max(np.abs(wet)) + 1e-9) * np.max(np.abs(self.buf[:, ch]))
            out[:, ch] += wet
        self.buf = out
    def wind(self, gain=0.05, cycles=3, bright=0.5):
        # 风声：低通噪声 + 整数周期慢起伏（循环无缝）
        noise = rng.standard_normal(self.n)
        spec = np.fft.rfft(noise)
        freqs = np.fft.rfftfreq(self.n, 1 / SR)
        spec *= 1.0 / (1 + (freqs / (300 + 700 * bright)) ** 2)
        w = np.fft.irfft(spec, self.n)
        w /= np.max(np.abs(w))
        t = np.arange(self.n) / SR
        dur = self.n / SR
        lfo = 0.55 + 0.45 * np.sin(2 * np.pi * cycles * t / dur + 1.3) * np.sin(2 * np.pi * (cycles + 2) * t / dur)
        self.buf[:, 0] += w * lfo * gain
        self.buf[:, 1] += np.roll(w, SR // 3) * lfo * gain
    def finish(self, path, peak=0.89):
        x = np.tanh(self.buf * 1.15)
        x *= peak / (np.max(np.abs(x)) + 1e-9)
        pcm = (x * 32767).astype('<i2')
        raw = path + '.raw'
        pcm.tofile(raw)
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '2',
                        '-i', raw, '-codec:a', 'libmp3lame', '-b:a', '64k', path], check=True)
        os.remove(raw)
        return os.path.getsize(path)

# ---------- 乐器 ----------
def pad_note(m, dur, gain=1.0):
    t = np.arange(int(dur * SR)) / SR
    f = midi(m); sig = np.zeros_like(t)
    for det in (-4, 0, 4):  # 微失谐弦乐群
        fd = f * 2 ** (det / 1200)
        for k in range(1, 9):
            sig += np.sin(2 * np.pi * fd * k * t + rng.uniform(0, 6.28)) / (k ** 1.6)
    env = np.minimum(1, t / 1.4) * np.minimum(1, (dur - t) / 1.6)
    env = np.clip(env, 0, 1) ** 1.5
    # 慢呼吸颤音
    env *= 0.9 + 0.1 * np.sin(2 * np.pi * 0.13 * t + rng.uniform(0, 6))
    return sig * env * gain * 0.16

def pluck(m, dur=2.6, gain=1.0):
    # 古筝拨弦：谐波列 + 高频先衰减 + 轻微下滑音
    t = np.arange(int(dur * SR)) / SR
    f = midi(m); sig = np.zeros_like(t)
    bend = 1 - 0.004 * np.exp(-t * 6)
    phase = 2 * np.pi * f * np.cumsum(bend) / SR
    for k in range(1, 13):
        sig += np.sin(k * phase + 0.3 * k) * np.exp(-t * (1.1 + 0.55 * k)) / (k ** 1.25)
    sig += rng.standard_normal(len(t)) * np.exp(-t * 90) * 0.25  # 拨弦噪声
    return sig * gain * 0.22

def flute(m, dur, gain=1.0):
    t = np.arange(int(dur * SR)) / SR
    f = midi(m)
    vib = 1 + 0.006 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, t / 0.5)
    phase = 2 * np.pi * f * np.cumsum(vib) / SR
    sig = np.sin(phase) + 0.28 * np.sin(2 * phase) + 0.07 * np.sin(3 * phase)
    env = np.minimum(1, t / 0.22) * np.minimum(1, (dur - t) / 0.35)
    return sig * np.clip(env, 0, 1) * gain * 0.16

def bass(m, dur, gain=1.0, bright=0.35):
    t = np.arange(int(dur * SR)) / SR
    f = midi(m)
    sig = np.sin(2 * np.pi * f * t) + bright * np.sin(4 * np.pi * f * t) + bright * 0.4 * np.sin(6 * np.pi * f * t)
    env = np.minimum(1, t / 0.03) * np.exp(-t * 1.1)
    return sig * env * gain * 0.30

def kick(gain=1.0):
    t = np.arange(int(0.34 * SR)) / SR
    f = 42 + 68 * np.exp(-t * 22)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)
    sig += rng.standard_normal(len(t)) * np.exp(-t * 160) * 0.3
    return sig * gain * 0.85

def tom(m=45, gain=1.0):
    t = np.arange(int(0.5 * SR)) / SR
    f = midi(m) * (1 - 0.25 * (1 - np.exp(-t * 14)))
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6.5)
    sig += rng.standard_normal(len(t)) * np.exp(-t * 70) * 0.18
    return sig * gain * 0.55

def shaker(gain=1.0, dur=0.09):
    t = np.arange(int(dur * SR)) / SR
    n = rng.standard_normal(len(t))
    n = np.diff(np.concatenate([[0], n]))  # 高通
    return n * np.exp(-t * 55) * gain * 0.10

# ---------- 白天：72 秒，12 小节 × 6 秒，D 小调 ----------
def make_day():
    tr = Track(72)
    # 和弦进行 Dm - Bb - F - Am - Dm - Bb - Gm - A - Dm - Bb - F - Am（回到 Dm 循环）
    chords = [(50, [50, 57, 62, 65]), (46, [46, 53, 58, 62]), (53, [53, 57, 60, 65]),
              (45, [45, 52, 57, 60]), (50, [50, 57, 62, 65]), (46, [46, 53, 58, 62]),
              (43, [43, 50, 55, 58]), (45, [45, 49, 52, 57]), (50, [50, 57, 62, 65]),
              (46, [46, 53, 58, 62]), (53, [53, 57, 60, 65]), (45, [45, 52, 57, 64])]
    for bar, (root, notes) in enumerate(chords):
        t0 = bar * 6.0
        for i, m in enumerate(notes):
            tr.add(pad_note(m, 7.2), t0, pan=-0.35 + 0.23 * i, gain=0.85)
        tr.add(bass(root - 12, 3.4, gain=0.75, bright=0.15), t0)
        tr.add(bass(root - 5, 2.8, gain=0.45, bright=0.12), t0 + 3.0)
    # 古筝旋律（D 小调五声，稀疏留白）
    mel = [(0.5, 74), (2.0, 77), (3.5, 76), (6.5, 74), (8.0, 70), (9.5, 72),
           (12.5, 77), (14.0, 81), (15.5, 79), (18.5, 76), (20.0, 74), (21.5, 72),
           (24.5, 74), (26.0, 77), (27.5, 81), (30.5, 82), (32.0, 81), (33.5, 77),
           (36.5, 79), (38.0, 76), (39.5, 74), (42.5, 73), (44.0, 76), (45.5, 74),
           (48.5, 77), (50.0, 74), (51.5, 72), (54.5, 70), (56.0, 72), (57.5, 74),
           (60.5, 77), (62.0, 81), (63.5, 79), (66.5, 76), (68.0, 74), (69.5, 69)]
    for t0, m in mel:
        tr.add(pluck(m, gain=0.9), t0, pan=rng.uniform(-0.3, 0.3))
        tr.add(pluck(m + 12, dur=1.6, gain=0.22), t0 + 0.75, pan=0.25)  # 泛音回声
    tr.wind(gain=0.045, cycles=3)
    tr.reverb(mix=0.15)
    return tr

# ---------- 夜晚：64 秒，20 小节 × 3.2 秒（步进 0.4 秒）----------
def make_night():
    tr = Track(64)
    bassline = [38, 38, 41, 38, 36, 36, 43, 40]  # D D F D C C G E
    for bar in range(20):
        t0 = bar * 3.2
        intense = bar >= 4  # 前 4 小节渐入
        for step in range(8):
            ts = t0 + step * 0.4
            if step % 2 == 0:
                tr.add(kick(1.0 if step == 0 else 0.72), ts)
            if intense and step in (3, 6):
                tr.add(tom(45 if step == 3 else 41, 0.8), ts, pan=-0.15)
            if intense:
                tr.add(shaker(0.8 if step % 2 else 0.45), ts + 0.2, pan=0.3)
            tr.add(bass(bassline[step], 0.38, gain=0.95 if intense else 0.7, bright=0.5), ts)
        # 低弦长音 + 小二度摩擦刺音
        tr.add(pad_note(50, 3.8, gain=0.7), t0, pan=-0.3)
        tr.add(pad_note(57, 3.8, gain=0.55), t0, pan=0.3)
        if bar % 4 == 3:
            tr.add(pad_note(75, 1.1, gain=0.5), t0 + 2.4, pan=0.2)
            tr.add(pad_note(76, 1.1, gain=0.5), t0 + 2.4, pan=-0.2)
        if bar % 5 == 4:  # 远处诡物低鸣
            tr.add(flute(50, 1.6, gain=0.5), t0 + 1.2, pan=-0.5)
    tr.wind(gain=0.06, cycles=5, bright=0.25)
    tr.reverb(mix=0.13, decay=1.8)
    return tr

# ---------- 胜利黎明：60 秒，12 小节 × 5 秒，F 大调 ----------
def make_dawn():
    tr = Track(60)
    chords = [(53, [53, 57, 60, 65]), (48, [48, 55, 60, 64]), (50, [50, 57, 62, 65]),
              (46, [46, 53, 58, 62]), (53, [53, 57, 60, 65]), (48, [48, 55, 60, 67]),
              (46, [46, 53, 58, 65]), (48, [48, 55, 60, 64]), (53, [53, 57, 60, 69]),
              (50, [50, 57, 62, 65]), (46, [46, 53, 58, 62]), (48, [48, 55, 60, 64])]
    for bar, (root, notes) in enumerate(chords):
        t0 = bar * 5.0
        for i, m in enumerate(notes):
            tr.add(pad_note(m, 6.0, gain=0.8), t0, pan=-0.35 + 0.23 * i)
        tr.add(bass(root - 12, 2.6, gain=0.65, bright=0.18), t0)
        tr.add(bass(root - 5, 2.2, gain=0.4, bright=0.15), t0 + 2.5)
        tr.add(kick(0.35), t0); tr.add(tom(53, 0.35), t0 + 2.5, pan=0.2)
        # 古筝琶音上行
        arp = [notes[1] + 12, notes[2] + 12, notes[3] + 12, notes[2] + 19]
        for i, m in enumerate(arp):
            tr.add(pluck(m, dur=2.0, gain=0.55), t0 + 0.6 + i * 0.55, pan=-0.3 + 0.2 * i)
    # 笛子主旋律
    mel = [(1.0, 77, 2.2), (3.5, 81, 1.6), (6.0, 79, 2.2), (8.5, 76, 1.6),
           (11.0, 74, 2.2), (13.5, 77, 1.6), (16.0, 79, 3.2), (21.0, 81, 2.2),
           (23.5, 84, 1.6), (26.0, 81, 2.2), (28.5, 79, 1.6), (31.0, 77, 3.2),
           (36.0, 79, 2.2), (38.5, 81, 1.6), (41.0, 84, 2.2), (43.5, 81, 1.6),
           (46.0, 79, 2.2), (48.5, 76, 1.6), (51.0, 74, 2.2), (53.5, 77, 1.6),
           (56.0, 72, 3.4)]
    for t0, m, d in mel:
        tr.add(flute(m, d, gain=0.95), t0, pan=0.1)
    tr.wind(gain=0.028, cycles=2, bright=0.8)
    tr.reverb(mix=0.17)
    return tr

if __name__ == '__main__':
    out_dir = os.path.join(ROOT, 'assets', 'bgm')
    os.makedirs(out_dir, exist_ok=True)
    data = {}
    for name, maker in [('day', make_day), ('night', make_night), ('dawn', make_dawn)]:
        path = os.path.join(out_dir, name + '.mp3')
        size = maker().finish(path)
        with open(path, 'rb') as f:
            data[name] = base64.b64encode(f.read()).decode()
        print(name, size, 'bytes, base64', len(data[name]))
    js_path = os.path.join(ROOT, 'js', 'bgm.js')
    with open(js_path, 'w') as f:
        f.write('// bgm.js —— 背景音乐数据（scripts/make_bgm.py 程序作曲渲染，base64 内嵌 mp3）\n')
        f.write('// 白天营地 / 夜晚诡潮 / 胜利黎明，循环无缝；assets/bgm/*.mp3 为同一音频的源文件\n')
        f.write('window.DL = window.DL || {};\nDL.BGM_DATA = {\n')
        for name in ('day', 'night', 'dawn'):
            b = data[name]
            chunks = ' +\n    '.join('"%s"' % b[i:i + 120] for i in range(0, len(b), 120))
            f.write('  %s: %s,\n' % (name, chunks))
        f.write('};\n')
    print('js/bgm.js', os.path.getsize(js_path), 'bytes')
