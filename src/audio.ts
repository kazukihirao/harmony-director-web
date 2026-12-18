/** 鍵盤、メトロノーム、うなり表示で共有するWeb Audio APIベースの音声エンジン。 */
export class ToneEngine {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private volume = 0.72
  private active = new Map<number, { oscillator: OscillatorNode; gain: GainNode }>()

  /** 初回利用時にAudioContextとマスターゲイン、コンプレッサーを生成します。 */
  async ready() {
    if (!this.context) {
      this.context = new AudioContext()
      this.master = this.context.createGain()
      this.master.gain.value = this.volume
      const compressor = this.context.createDynamicsCompressor()
      compressor.threshold.value = -3
      compressor.knee.value = 0
      compressor.ratio.value = 20
      compressor.attack.value = 0.003
      compressor.release.value = 0.15
      this.master.connect(compressor)
      compressor.connect(this.context.destination)
    }
    if (this.context.state !== 'running') await this.context.resume()
    return this.context
  }

  /** 全ての音声出力へ共通するマスター音量を滑らかに変更します。 */
  setVolume(value: number) {
    this.volume = value
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(value, this.context.currentTime, 0.015)
    }
  }

  /** 指定した鍵盤IDと周波数で正弦波を開始し、短いアタックで発音します。 */
  async start(id: number, frequency: number) {
    const ctx = await this.ready()
    this.stop(id)
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime)
    gain.gain.setValueAtTime(0, ctx.currentTime)
    gain.gain.linearRampToValueAtTime(0.22, ctx.currentTime + 0.025)
    oscillator.connect(gain)
    gain.connect(this.master!)
    oscillator.start()
    this.active.set(id, { oscillator, gain })
  }

  /** 指定した鍵盤IDの音をリリースし、短いフェードアウト後に停止します。 */
  stop(id: number) {
    const item = this.active.get(id)
    if (!item || !this.context) return
    const now = this.context.currentTime
    item.gain.gain.cancelScheduledValues(now)
    item.gain.gain.setTargetAtTime(0, now, 0.018)
    item.oscillator.stop(now + 0.09)
    this.active.delete(id)
  }

  /** メトロノーム用の短いクリック音を生成します。 */
  async click(accent = false) {
    const ctx = await this.ready()
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = accent ? 1320 : 880
    gain.gain.setValueAtTime(0.0001, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(accent ? 0.24 : 0.13, ctx.currentTime + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.075)
    oscillator.connect(gain)
    gain.connect(this.master!)
    oscillator.start()
    oscillator.stop(ctx.currentTime + 0.085)
  }
}

export const toneEngine = new ToneEngine()

/** MIDI番号と基準ピッチから平均律の周波数を計算します。 */
export function equalTemperamentFrequency(midi: number, a4: number) {
  return a4 * Math.pow(2, (midi - 69) / 12)
}

// 初版の汎用5-limit純正律。主音に対する音程比を使用する。
// HD-300互換を保証するものではなく、調性別テーブルは今後実装する。
const JUST_RATIOS: Record<number, number> = {
  0: 1, 1: 16 / 15, 2: 9 / 8, 3: 6 / 5, 4: 5 / 4, 5: 4 / 3,
  6: 45 / 32, 7: 3 / 2, 8: 8 / 5, 9: 5 / 3, 10: 9 / 5, 11: 15 / 8
}

/** 主音を基準に純正律の簡易比を適用し、オクターブを考慮した周波数を計算します。 */
export function justFrequency(midi: number, a4: number, tonicMidi: number) {
  const semitones = ((midi - tonicMidi) % 12 + 12) % 12
  const octave = Math.floor((midi - tonicMidi) / 12)
  return a4 * Math.pow(2, (tonicMidi - 69) / 12) * JUST_RATIOS[semitones] * Math.pow(2, octave)
}

/** MIDI番号を日本語の音名とオクターブ番号へ変換します。 */
export function noteName(midi: number) {
  const names = ['ド', 'ド♯', 'レ', 'ミ♭', 'ミ', 'ファ', 'ファ♯', 'ソ', 'ソ♯', 'ラ', 'シ♭', 'シ']
  return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
}