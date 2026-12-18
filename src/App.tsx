import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AudioLines, Mic, MicOff, Minus, Music2, Plus, RotateCcw, Settings2, Volume2, Waves, Play, CircleStop, ChartNoAxesColumnIncreasing } from 'lucide-react'
import { detectPitch } from './tuner'
import { equalTemperamentFrequency, justFrequency, noteName, toneEngine } from './audio'
import { harmonicForBand, PEAK_HOLD_MS, updatePeakHold } from './spectrum'

type Tuning = 'equal' | 'just'
const START_MIDI = 48
const KEY_COUNT = 25

/** マイクのスペクトラム、推定基音、ピークホールドを描画するパネル。 */
function SpectrumPanel() {
  const [active, setActive] = useState(false)
  const [error, setError] = useState('')
  const [inputDb, setInputDb] = useState<number | null>(null)
  const [peakHold, setPeakHold] = useState(false)
  const [peakHoldSeconds, setPeakHoldSeconds] = useState(PEAK_HOLD_MS / 1000)
  const [fundamental, setFundamental] = useState<number | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const mountedRef = useRef(false)
  const peakHoldRef = useRef(false)
  const peakHoldSecondsRef = useRef(peakHoldSeconds)
  const peaksRef = useRef(new Float32Array(72))
  const peakTimesRef = useRef(new Float64Array(72))
  const lastPeakTimeRef = useRef(0)

  const releaseAudio = () => {
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    analyserRef.current = null
    peaksRef.current.fill(0)
    peakTimesRef.current.fill(0)
    lastPeakTimeRef.current = 0
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
    contextRef.current = null
  }

  const stop = () => {
    releaseAudio()
    setActive(false)
    setInputDb(null)
    setFundamental(null)
  }

  const togglePeakHold = () => {
    const enabled = !peakHoldRef.current
    peakHoldRef.current = enabled
    peaksRef.current.fill(0)
    peakTimesRef.current.fill(0)
    lastPeakTimeRef.current = 0
    setPeakHold(enabled)
  }

  const start = async () => {
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('マイク入力を利用できません。HTTPS接続のSafariまたは対応ブラウザをご利用ください。')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      })
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      streamRef.current = stream
      const context = new AudioContext()
      contextRef.current = context
      await context.resume()
      const analyser = context.createAnalyser()
      analyser.fftSize = 4096
      analyser.smoothingTimeConstant = 0.78
      context.createMediaStreamSource(stream).connect(analyser)
      analyserRef.current = analyser
      setActive(true)
    } catch (e) {
      releaseAudio()
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : 'マイクを開始できませんでした。')
        setActive(false)
      }
    }
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      releaseAudio()
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let frame = 0
    let frameCount = 0
    let data: Uint8Array<ArrayBuffer> | null = null
    let timeData: Float32Array<ArrayBuffer> | null = null
    let estimatedFundamental: number | null = null
    let lastPitchTime = -Infinity
    const bands = new Uint8Array(72)
    const draw = (now: number) => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const ratio = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = '#0d1927'
      ctx.fillRect(0, 0, width, height)

      const left = 42, right = width - 12, top = 14, bottom = height - 31
      const plotWidth = right - left, plotHeight = bottom - top
      const minHz = 30, maxHz = 16000

      // 横軸は周波数比を等間隔にする対数スケールで描画します。
      const xForHz = (hz: number) => left + Math.log(hz / minHz) / Math.log(maxHz / minHz) * plotWidth
      const frequencies = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
      ctx.font = "9px 'DM Mono', monospace"
      ctx.textAlign = 'center'
      frequencies.forEach(hz => {
        const x = xForHz(hz)
        ctx.strokeStyle = '#24374a'
        ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke()
        ctx.fillStyle = '#8295a9'
        ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x, height - 10)
      })
      for (let i = 1; i <= 4; i++) {
        const y = top + plotHeight * i / 5
        ctx.strokeStyle = '#1c2d3e'
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke()
      }

      const analyser = analyserRef.current
      if (analyser) {
        if (!data || data.length !== analyser.frequencyBinCount) data = new Uint8Array(analyser.frequencyBinCount)
        analyser.getByteFrequencyData(data)
        const sampleRate = contextRef.current!.sampleRate
        const nyquist = sampleRate / 2
        if (now - lastPitchTime >= 100) {
          // 基音推定は約10Hzで更新し、毎フレームの解析負荷を抑えます。
          if (!timeData || timeData.length !== analyser.fftSize) timeData = new Float32Array(analyser.fftSize)
          analyser.getFloatTimeDomainData(timeData)
          estimatedFundamental = detectPitch(timeData, sampleRate)?.frequency ?? null
          setFundamental(estimatedFundamental)
          lastPitchTime = now
        }
        const count = 72
        const gap = 2
        const barWidth = Math.max(1, plotWidth / count - gap)
        let peak = 0
        for (let i = 0; i < count; i++) {
          // 30Hzから16kHzまでの帯域を対数幅で72分割し、各帯域の最大振幅を取得します。
          const low = minHz * Math.pow(maxHz / minHz, i / count)
          const high = minHz * Math.pow(maxHz / minHz, (i + 1) / count)
          const firstBin = Math.max(1, Math.floor(low / nyquist * data.length))
          const lastBin = Math.min(data.length - 1, Math.ceil(Math.min(high, nyquist) / nyquist * data.length))
          let value = 0
          for (let bin = firstBin; bin <= lastBin; bin++) value = Math.max(value, data[bin])
          bands[i] = value
          peak = Math.max(peak, value)
          const level = Math.max(0, (value - 20) / 235)
          const barHeight = Math.max(2, level * plotHeight)
          const x = left + i * plotWidth / count
          const gradient = ctx.createLinearGradient(0, bottom - barHeight, 0, bottom)
          // 基音帯は黄色、倍音帯は紫、それ以外は入力スペクトラム色で表示します。
          const harmonic = harmonicForBand(low, high, estimatedFundamental)
          if (harmonic === 1) {
            gradient.addColorStop(0, '#ffdc92')
            gradient.addColorStop(1, '#c87d32')
          } else if (harmonic !== null) {
            gradient.addColorStop(0, '#e3b9ff')
            gradient.addColorStop(1, '#8e56c5')
          } else {
            gradient.addColorStop(0, '#9ef4df')
            gradient.addColorStop(1, '#308c91')
          }
          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.roundRect(x, bottom - barHeight, barWidth, barHeight, 2)
          ctx.fill()
        }
        if (peakHoldRef.current) {
          const previousTime = lastPeakTimeRef.current || now
          updatePeakHold(peaksRef.current, peakTimesRef.current, bands, now, previousTime, peakHoldSecondsRef.current * 1000)
          lastPeakTimeRef.current = now
          ctx.fillStyle = '#ff728c'
          for (let i = 0; i < count; i++) {
            if (peaksRef.current[i] <= 20) continue
            const level = (peaksRef.current[i] - 20) / 235
            const x = left + i * plotWidth / count
            ctx.fillRect(x, bottom - level * plotHeight - 2, barWidth, 3)
          }
        }
        if (frameCount++ % 8 === 0 && mountedRef.current) {
          setInputDb(peak === 0 ? null : Math.round((peak / 255) * 100))
        }
      } else {
        estimatedFundamental = null
        lastPitchTime = -Infinity
        ctx.fillStyle = '#72879c'
        ctx.font = "12px 'Noto Sans JP', sans-serif"
        ctx.textAlign = 'center'
        ctx.fillText('マイクを開始すると周波数分布を表示します', left + plotWidth / 2, top + plotHeight / 2)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <section className="spectrum-layout">
    <div className="panel spectrum-main">
      <span className="eyebrow">LIVE FREQUENCY ANALYZER</span><h2>リアルタイム・スペクトラム</h2>
      <p className="keyboard-help">マイクで集音した音の周波数成分をリアルタイムに表示します。</p>
      <div className="spectrum-chart">
        <canvas ref={canvasRef} role="img" aria-label="マイク入力の周波数スペクトラム。横軸は周波数、縦軸は音の強さです。基音は黄色、倍音の位置は紫色、ピークホールドはピンク色です。" />
      </div>
      <div className="spectrum-axis"><span>低音</span><span>周波数 (Hz・対数表示)</span><span>高音</span></div>
      <div className="spectrum-legend" aria-label="グラフの凡例">
        <span><i className="legend-spectrum"/>入力</span>
        <span><i className="legend-fundamental"/>基音</span>
        <span><i className="legend-harmonic"/>倍音の位置</span>
        <span><i className="legend-peak"/>ピークホールド</span>
      </div>
      <button className={active ? 'start-button stop' : 'start-button'} onClick={() => active ? stop() : void start()}>
        {active ? <><MicOff size={19}/> マイク停止</> : <><Mic size={19}/> マイクを開始</>}
      </button>
      {error && <p className="tuner-error">{error}</p>}
      <p className="hint center">音声は端末内で解析し、録音・送信しません。マイク利用には許可が必要です。</p>
    </div>
    <div className="panel spectrum-info">
      <span className="eyebrow">INPUT MONITOR</span><h2>入力状態</h2>
      <div className="signal-status"><span className={active ? 'signal-dot on' : 'signal-dot'}/><strong>{active ? 'マイク入力中' : '停止中'}</strong></div>
      <div className="signal-row"><span>入力レベル</span><strong>{inputDb === null ? '---' : `${inputDb}%`}</strong></div>
      <div className="signal-row"><span>解析方式</span><strong>FFT</strong></div>
      <div className="signal-row"><span>周波数範囲</span><strong>30 Hz – 16 kHz</strong></div>
      <div className="signal-row"><span>推定基音</span><strong>{fundamental === null ? '---' : `${fundamental.toFixed(1)} Hz`}</strong></div>
      <div className="control-block">
        <div className="label-row"><label htmlFor="spectrum-peak-hold">ピークホールド</label><strong>{peakHold ? 'ON' : 'OFF'}</strong></div>
        <input id="spectrum-peak-hold" type="checkbox" checked={peakHold} onChange={togglePeakHold}/>
        <div className="label-row spectrum-hold-time"><label htmlFor="spectrum-hold-time">保持時間</label></div>
        <select id="spectrum-hold-time" value={peakHoldSeconds} onChange={e => {
          const seconds = Number(e.target.value)
          peakHoldSecondsRef.current = seconds
          setPeakHoldSeconds(seconds)
        }}>
          {[3, 5, 10, 15, 20, 25, 30].map(seconds => <option key={seconds} value={seconds}>{seconds}秒</option>)}
        </select>
        <p className="hint">各周波数帯のピークを{peakHoldSeconds}秒保持した後、徐々に減衰します。オフまたはマイク停止で消去します。</p>
      </div>
      <div className="tuner-tip"><strong>グラフの見方</strong><p>横軸は周波数（対数表示）、縦軸はその周波数成分の強さです。基音は単音から推定し、倍音はその整数倍の位置を示します。和音や雑音では正しく推定できない場合があります。</p></div>
    </div>
  </section>
}

/** 単音入力を検出し、基準ピッチとのずれをcent単位で表示するチューナーパネル。 */
function TunerPanel({ a4, inputLevel, setInputLevel }: { a4: number; inputLevel: number; setInputLevel: (value: number) => void }) {
  const [active, setActive] = useState(false)
  const [frequency, setFrequency] = useState<number | null>(null)
  const [clarity, setClarity] = useState(0)
  const [error, setError] = useState('')
  const streamRef = useRef<MediaStream | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const inputGainRef = useRef<GainNode | null>(null)
  const inputLevelRef = useRef(inputLevel)
  inputLevelRef.current = inputLevel
  const analyserRef = useRef<AnalyserNode | null>(null)
  const bufferRef = useRef<Float32Array | null>(null)
  const frameRef = useRef<number | null>(null)

  const stop = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
    contextRef.current = null
    inputGainRef.current = null
    analyserRef.current = null
    bufferRef.current = null
    setActive(false); setFrequency(null); setClarity(0)
  }

  const start = async () => {
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('マイク入力を利用できません。HTTPS接続のSafariまたは対応ブラウザをご利用ください。')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      streamRef.current = stream
      const context = new AudioContext()
      contextRef.current = context
      await context.resume()
      const source = context.createMediaStreamSource(stream)
      const inputGain = context.createGain()
      inputGain.gain.value = inputLevelRef.current / 100
      const analyser = context.createAnalyser()
      analyser.fftSize = 8192
      analyser.smoothingTimeConstant = 0
      source.connect(inputGain)
      inputGain.connect(analyser)
      inputGainRef.current = inputGain
      analyserRef.current = analyser
      bufferRef.current = new Float32Array(analyser.fftSize)
      setActive(true)
      let frameCount = 0
      const update = () => {
        const node = analyserRef.current, buffer = bufferRef.current
        if (!node || !buffer) return
        // 20 analyses/second are sufficient for a tuner and reduce mobile CPU use.
        if (frameCount++ % 3 === 0) {
          node.getFloatTimeDomainData(buffer)
          const result = detectPitch(buffer, context.sampleRate)
          setFrequency(result?.frequency ?? null)
          setClarity(result?.clarity ?? 0)
        }
        frameRef.current = requestAnimationFrame(update)
      }
      update()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'マイクを開始できませんでした。')
      stop()
    }
  }

  useEffect(() => {
    if (inputGainRef.current && contextRef.current) {
      inputGainRef.current.gain.setTargetAtTime(inputLevel / 100, contextRef.current.currentTime, 0.015)
    }
  }, [inputLevel])

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    streamRef.current?.getTracks().forEach(track => track.stop())
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
  }, [])

  const midi = frequency === null ? null : Math.round(69 + 12 * Math.log2(frequency / a4))
  const target = midi === null ? null : a4 * Math.pow(2, (midi - 69) / 12)
  const cents = frequency === null || target === null ? null : 1200 * Math.log2(frequency / target)
  const needle = cents === null ? 0 : Math.max(-50, Math.min(50, cents))
  return <section className="tuner-layout">
    <div className="panel tuner-main">
      <span className="eyebrow">CHROMATIC TUNER</span><h2>クロマチック・チューナー</h2>
      <p className="keyboard-help">マイク入力から単音の基本周波数をリアルタイム検出します。</p>
      <div className="tuner-note"><span className="eyebrow">DETECTED NOTE</span><strong>{midi === null ? '--' : noteName(midi)}</strong>
        <span className="tuner-hz">{frequency === null ? '---.-' : frequency.toFixed(1)} <small>Hz</small></span>
        <span className={cents === null ? 'tuner-cents idle' : Math.abs(cents) < 5 ? 'tuner-cents in-tune' : 'tuner-cents'}>{cents === null ? '音を待っています' : `${cents > 0 ? '+' : ''}${cents.toFixed(1)} cent`}</span>
      </div>
      <div className="meter-wrap"><div className="meter-labels"><span>♭ FLAT</span><span>IN TUNE</span><span>SHARP ♯</span></div>
        <div className="meter"><div className="meter-center"/><div className="meter-needle" style={{left: `${50 + needle}%`}}/></div>
        <div className="meter-scale"><span>-50</span><span>-25</span><span>0</span><span>+25</span><span>+50</span></div>
      </div>
      <button className={active ? 'start-button stop' : 'start-button'} onClick={() => active ? stop() : void start()}>{active ? <><MicOff size={19}/> マイク停止</> : <><Mic size={19}/> マイクを開始</>}</button>
      {error && <p className="tuner-error">{error}</p>}
      <p className="hint center">基準ピッチ A4 = {a4.toFixed(1)} Hz · 音声は端末内で解析し、録音・送信しません。</p>
    </div>
    <div className="panel tuner-info"><span className="eyebrow">SIGNAL MONITOR</span><h2>入力状態</h2>
      <div className="signal-status"><span className={active ? 'signal-dot on' : 'signal-dot'}/><strong>{active ? 'マイク入力中' : '停止中'}</strong></div>
      <div className="control-block">
        <div className="label-row"><label htmlFor="input-level">マイク入力感度</label><strong>{inputLevel}%</strong></div>
        <input id="input-level" type="range" min="0" max="400" step="10" value={inputLevel} onChange={e => setInputLevel(Number(e.target.value))}/>
        <div className="range-labels"><span>0%</span><span>400%</span></div>
        <p className="hint">端末から受け取った音声を解析前に増減します。上げすぎると雑音も増えます。</p>
      </div>
      <div className="signal-row"><span>検出周波数</span><strong>{frequency === null ? '---' : `${frequency.toFixed(2)} Hz`}</strong></div>
      <div className="signal-row"><span>検出確度</span><strong>{frequency === null ? '---' : `${Math.round(clarity * 100)}%`}</strong></div>
      <div className="signal-row"><span>基準ピッチ</span><strong>{a4.toFixed(1)} Hz</strong></div>
      <div className="signal-row"><span>目標精度</span><strong>±5 cent</strong></div>
      <div className="tuner-tip"><strong>測定のコツ</strong><p>静かな場所で楽器を単音で伸ばしてください。和音・雑音・強い倍音を含む入力では誤検出する場合があります。</p></div>
    </div>
  </section>
}

/** 周波数差からうなりの周期を再現し、音量変化を視覚化するパネル。 */
function BeatPanel({ volume }: { volume: number }) {
  const [baseHz, setBaseHz] = useState(440)
  const [difference, setDifference] = useState(2)
  const [active, setActive] = useState(false)
  const [pulse, setPulse] = useState(0.5)
  const [error, setError] = useState('')
  const contextRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const volumeRef = useRef(volume)
  volumeRef.current = volume
  const oscillatorsRef = useRef<OscillatorNode[]>([])
  const frameRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const differenceRef = useRef(difference)
  differenceRef.current = difference

  const stop = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    oscillatorsRef.current.forEach(osc => { try { osc.stop() } catch { /* already stopped */ } })
    oscillatorsRef.current = []
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
    contextRef.current = null
    masterRef.current = null
    setActive(false)
    setPulse(0.5)
  }

  const start = async () => {
    setError('')
    try {
      const ctx = new AudioContext()
      contextRef.current = ctx
      await ctx.resume()
      const master = ctx.createGain()
      master.gain.value = 0.18 * volumeRef.current / 100
      master.connect(ctx.destination)
      masterRef.current = master
      const oscillators = [baseHz, baseHz + difference].map(freq => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = freq
        gain.gain.value = 0.5
        osc.connect(gain); gain.connect(master); osc.start()
        return osc
      })
      oscillatorsRef.current = oscillators
      startedAtRef.current = performance.now()
      setActive(true)
      const animate = (now: number) => {
        const elapsed = (now - startedAtRef.current) / 1000
        // 2音の周波数差（Hz）が理論上のうなり回数/秒に相当します。
        setPulse(Math.abs(Math.cos(Math.PI * differenceRef.current * elapsed)))
        frameRef.current = requestAnimationFrame(animate)
      }
      frameRef.current = requestAnimationFrame(animate)
    } catch (e) {
      setError(e instanceof Error ? `音声を開始できませんでした: ${e.message}` : '音声を開始できませんでした。')
      stop()
    }
  }

  useEffect(() => {
    if (masterRef.current && contextRef.current) {
      masterRef.current.gain.setTargetAtTime(0.18 * volume / 100, contextRef.current.currentTime, 0.015)
    }
  }, [volume])

  useEffect(() => {
    if (!active || !contextRef.current) return
    const now = contextRef.current.currentTime
    oscillatorsRef.current[0]?.frequency.setTargetAtTime(baseHz, now, 0.02)
    oscillatorsRef.current[1]?.frequency.setTargetAtTime(baseHz + difference, now, 0.02)
  }, [baseHz, difference, active])

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    oscillatorsRef.current.forEach(osc => { try { osc.stop() } catch { /* already stopped */ } })
    if (contextRef.current && contextRef.current.state !== 'closed') void contextRef.current.close()
  }, [])

  return <section className="beat-study-layout">
    <div className="panel beat-study-main">
      <span className="eyebrow">BEAT / INTERFERENCE LAB</span><h2>うなり・ビートの可視化</h2>
      <p className="keyboard-help">わずかに異なる2つの音を同時に鳴らし、音量が周期的に変化する現象を確認します。</p>
      <div className="beat-rate"><strong>{difference.toFixed(1)}</strong><span>回 / 秒</span><small>理論上のうなり回数</small></div>
      <div className="pulse-visual" aria-label={`音量変化 ${Math.round(pulse * 100)} パーセント`}>
        <div className="pulse-ring" style={{ transform: `scale(${0.72 + pulse * 0.28})`, opacity: 0.25 + pulse * 0.75 }} />
        <div className="pulse-core" style={{ transform: `scale(${0.55 + pulse * 0.45})`, opacity: 0.35 + pulse * 0.65 }} />
      </div>
      <div className="pulse-caption"><span>音量変化のイメージ</span><strong>{active ? (pulse > 0.85 ? '大きい' : pulse < 0.15 ? '小さい' : '変化中') : '停止中'}</strong></div>
      <button className={active ? 'start-button stop' : 'start-button'} onClick={() => active ? stop() : void start()}>{active ? '再生を停止' : '2つの音を再生'}</button>
      {error && <p className="tuner-error">{error}</p>}
      <p className="hint center">音声はブラウザ内で生成します。音量に注意して再生してください。</p>
    </div>
    <div className="panel beat-study-settings">
      <span className="eyebrow">TONE GENERATOR</span><h2>音の設定</h2>
      <div className="control-block">
        <div className="label-row"><label>音 A の周波数</label><strong>{baseHz.toFixed(1)} Hz</strong></div>
        <input aria-label="音Aの周波数" type="range" min="400" max="480" step="0.5" value={baseHz} onChange={e => setBaseHz(Number(e.target.value))}/>
        <div className="range-labels"><span>400 Hz</span><span>480 Hz</span></div>
      </div>
      <div className="control-block">
        <div className="label-row"><label>音 B との差</label><strong>+{difference.toFixed(1)} Hz</strong></div>
        <input aria-label="2音の周波数差" type="range" min="0" max="10" step="0.1" value={difference} onChange={e => setDifference(Number(e.target.value))}/>
        <div className="range-labels"><span>同じ高さ</span><span>+10 Hz</span></div>
      </div>
      <div className="tone-comparison">
        <div><span>音 A</span><strong>{baseHz.toFixed(1)} <small>Hz</small></strong></div>
        <div><span>音 B</span><strong>{(baseHz + difference).toFixed(1)} <small>Hz</small></strong></div>
      </div>
      <div className="tuner-tip"><strong>聴き方の目安</strong><p>差が小さいほど、ゆっくりしたうなりになります。2つの周波数が一致すると、理論上うなりは発生しません。実際の楽器では音色や倍音、部屋の響きによって聞こえ方が変わります。</p></div>
    </div>
  </section>
}

/** アプリ全体のタブ切替、音律設定、鍵盤、メトロノームを統括します。 */
function App() {
  const [tuning, setTuning] = useState<Tuning>('equal')
  const [a4, setA4] = useState(440)
  const [transpose, setTranspose] = useState(0)
  const [tonic, setTonic] = useState(60)
  const [volume, setVolume] = useState(100)
  const [inputLevel, setInputLevel] = useState(100)
  const [bpm, setBpm] = useState(100)
  const [beats, setBeats] = useState(4)
  const [running, setRunning] = useState(false)
  const [beat, setBeat] = useState(0)
  const [tab, setTab] = useState<'keyboard' | 'metronome' | 'tuner' | 'spectrum' | 'beat'>('keyboard')
  const timer = useRef<number | null>(null)
  const currentBeat = useRef(0)

  const keys = useMemo(() => Array.from({ length: KEY_COUNT }, (_, i) => START_MIDI + i), [])
  const frequency = (midi: number) => tuning === 'equal'
    ? equalTemperamentFrequency(midi + transpose, a4)
    : justFrequency(midi + transpose, a4, tonic)

  useEffect(() => { toneEngine.setVolume(volume / 100) }, [volume])
  useEffect(() => () => {
    if (timer.current !== null) window.clearInterval(timer.current)
  }, [])

  const stopMetronome = () => {
    if (timer.current !== null) window.clearInterval(timer.current)
    timer.current = null
    setRunning(false)
    setBeat(0)
    currentBeat.current = 0
  }

  const startMetronome = async () => {
    if (running) { stopMetronome(); return }
    await toneEngine.ready()
    currentBeat.current = 0
    const tick = () => {
      const index = currentBeat.current % beats
      setBeat(index + 1)
      void toneEngine.click(index === 0)
      currentBeat.current += 1
    }
    tick()
    timer.current = window.setInterval(tick, 60000 / bpm)
    setRunning(true)
  }

  const blackKey = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12)
  const keyLabel = (midi: number) => noteName(midi + transpose).replace(/[0-9]/g, '')
  const playKey = (midi: number) => void toneEngine.start(midi, frequency(midi))
  const stopKey = (midi: number) => toneEngine.stop(midi)

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><AudioLines size={22}/></div><div><strong>HARMONY PRACTICE</strong><span>合奏練習アシスタント · BETA</span></div></div>
        <div className="status"><span className="status-dot"/> AUDIO ENGINE READY</div>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">PRACTICE CONSOLE</p>
          <h1>音を合わせる。<em>響きを整える。</em></h1>
          <p className="subtitle">鍵盤・音程・テンポをひとつの画面でコントロール。</p>
        </div>
        <div className="hero-meta"><span>基準音 A4</span><strong>{a4.toFixed(1)} <small>Hz</small></strong></div>
      </section>

      <nav className="tabs">
        <button className={tab === 'keyboard' ? 'tab active' : 'tab'} onClick={() => setTab('keyboard')}><Music2 size={17}/> 鍵盤・音程</button>
        <button className={tab === 'metronome' ? 'tab active' : 'tab'} onClick={() => setTab('metronome')}><Activity size={17}/> メトロノーム</button>
        <button className={tab === 'tuner' ? 'tab active' : 'tab'} onClick={() => setTab('tuner')}><Mic size={17}/> チューナー</button>
        <button className={tab === 'spectrum' ? 'tab active' : 'tab'} onClick={() => setTab('spectrum')}><ChartNoAxesColumnIncreasing size={17}/> スペクトラム</button>
        <button className={tab === 'beat' ? 'tab active' : 'tab'} onClick={() => setTab('beat')}><Waves size={17}/> うなり</button>
      </nav>

      <div className="panel output-volume">
        <div className="label-row"><label htmlFor="output-volume"><Volume2 size={15}/> 再生音量</label><strong>{volume}%</strong></div>
        <input id="output-volume" type="range" min="0" max="200" value={volume} onChange={e => setVolume(Number(e.target.value))}/>
        <div className="range-labels"><span>0%</span><span>200%</span></div>
        <p className="hint">鍵盤・メトロノーム・うなりに共通。端末本体の音量も調整してください。</p>
      </div>

      {tab === 'beat' ? <BeatPanel volume={volume}/> : tab === 'tuner' ? <TunerPanel a4={a4} inputLevel={inputLevel} setInputLevel={setInputLevel}/> : tab === 'spectrum' ? <SpectrumPanel/> : tab === 'keyboard' ? <section className="workspace">
        <div className="panel settings-panel">
          <div className="panel-heading"><div><span className="eyebrow">TUNING CONTROL</span><h2>音程設定</h2></div><Settings2 size={19}/></div>
          <div className="control-block">
            <label>音律</label>
            <div className="segmented">
              <button className={tuning === 'equal' ? 'selected' : ''} onClick={() => setTuning('equal')}>平均律</button>
              <button className={tuning === 'just' ? 'selected' : ''} onClick={() => setTuning('just')}>純正律・簡易</button>
            </div>
            {tuning === 'just' && <p className="hint">主音に対する5-limit音程比を使う簡易方式です。調性に応じた音程テーブルは今後拡張します。</p>}
          </div>
          <div className="control-block">
            <div className="label-row"><label>基準ピッチ A4</label><strong>{a4.toFixed(1)} Hz</strong></div>
            <input aria-label="基準ピッチ" type="range" min="430" max="450.3" step="0.1" value={a4} onChange={e => setA4(Number(e.target.value))}/>
            <div className="range-labels"><span>430.0 Hz</span><span>450.3 Hz</span></div>
            <div className="quick-values">{[435, 438, 440, 442, 445].map(v => <button key={v} className={a4 === v ? 'chip active-chip' : 'chip'} onClick={() => setA4(v)}>{v}</button>)}</div>
          </div>
          <div className="control-block">
            <div className="label-row"><label>移調</label><strong>{transpose > 0 ? '+' : ''}{transpose} 半音</strong></div>
            <div className="stepper"><button aria-label="移調を下げる" onClick={() => setTranspose(v => Math.max(-12, v - 1))}><Minus size={16}/></button><span>{transpose === 0 ? 'C / 0' : `${transpose > 0 ? '+' : ''}${transpose}`}</span><button aria-label="移調を上げる" onClick={() => setTranspose(v => Math.min(12, v + 1))}><Plus size={16}/></button><button className="reset" onClick={() => setTranspose(0)}><RotateCcw size={14}/></button></div>
          </div>
          {tuning === 'just' && <div className="control-block"><label>純正律の主音</label><select value={tonic} onChange={e => setTonic(Number(e.target.value))}>{Array.from({length:12},(_,i)=><option key={i} value={60+i}>{noteName(60+i).replace(/[0-9]/g,'')}</option>)}</select></div>}
        </div>

        <div className="panel keyboard-panel">
          <div className="panel-heading"><div><span className="eyebrow">VIRTUAL INSTRUMENT</span><h2>バーチャル鍵盤</h2></div><span className="key-range">C3 — C5</span></div>
          <p className="keyboard-help">鍵盤をタップ／クリックして発音。押している間、音が鳴ります。</p>
          <div className="keyboard-scroll"><div className="keyboard">
            {keys.filter(m => !blackKey(m)).map(midi => {
              const index = midi - START_MIDI
              const whiteBefore = keys.slice(0, index).filter(m => !blackKey(m)).length
              const left = whiteBefore * (100 / 15)
              return <button key={midi} className="white-key" style={{ left: `${left}%` }} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); playKey(midi) }} onPointerUp={() => stopKey(midi)} onPointerCancel={() => stopKey(midi)} onLostPointerCapture={() => stopKey(midi)}><span>{keyLabel(midi)}</span></button>
            })}
            {keys.filter(blackKey).map(midi => {
              const index = midi - START_MIDI
              const whiteBefore = keys.slice(0, index).filter(m => !blackKey(m)).length
              const left = whiteBefore * (100 / 15) - 2.1
              return <button key={midi} className="black-key" style={{ left: `${left}%` }} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); playKey(midi) }} onPointerUp={() => stopKey(midi)} onPointerCancel={() => stopKey(midi)} onLostPointerCapture={() => stopKey(midi)} aria-label={noteName(midi)} />
            })}
          </div></div>
          <div className="keyboard-footer"><span><i className="legend-white"/> 白鍵</span><span><i className="legend-black"/> 黒鍵</span><span className="octave-note">25鍵 · 2オクターブ</span></div>
          <div className="note-readout"><div><span className="eyebrow">CURRENT CONFIGURATION</span><strong>{tuning === 'equal' ? '平均律' : '純正律（簡易5-limit）'} · A4 {a4.toFixed(1)} Hz</strong></div><span className="readout-icon"><AudioLines size={20}/></span></div>
        </div>
      </section> : <section className="metronome-layout">
        <div className="panel metronome-panel">
          <span className="eyebrow">TEMPO TRAINER</span><h2>メトロノーム</h2>
          <div className="tempo-display"><strong>{bpm}</strong><span>BPM</span></div>
          <input className="tempo-slider" aria-label="テンポ" type="range" min="32" max="280" value={bpm} onChange={e => setBpm(Number(e.target.value))}/>
          <div className="tempo-controls"><button onClick={() => setBpm(v => Math.max(32,v-1))}><Minus size={18}/></button><button onClick={() => setBpm(v => Math.min(280,v+1))}><Plus size={18}/></button></div>
          <div className="beat-setting"><label>拍子</label><select value={beats} onChange={e => setBeats(Number(e.target.value))}>{[2,3,4,5,6,7,8,9,12].map(n=><option key={n} value={n}>{n} 拍子</option>)}</select></div>
          <button className={running ? 'start-button stop' : 'start-button'} onClick={() => void startMetronome()}>{running ? <><CircleStop size={20}/> 停止</> : <><Play size={20} fill="currentColor"/> スタート</>}</button>
          <p className="hint center">画面を開いたままご使用ください。iOSでは消音モードや画面ロック時の挙動を実機で確認してください。</p>
        </div>
        <div className="panel beat-panel"><span className="eyebrow">BEAT INDICATOR</span><h2>拍カウント</h2><div className="beat-lights">{Array.from({length:beats},(_,i)=><div key={i} className={running && beat === i+1 ? 'beat-light lit' : 'beat-light'}><strong>{i+1}</strong><span>{i===0?'アクセント':'BEAT'}</span></div>)}</div><div className="beat-summary"><span>テンポ</span><strong>{bpm} BPM</strong><span>拍子</span><strong>{beats}/4</strong></div></div>
      </section>}

      <footer><span>HARMONY PRACTICE <b>0.1.0</b></span><span>音声処理はこの端末内で実行されます</span></footer>
    </main>
  )
}

export default App
