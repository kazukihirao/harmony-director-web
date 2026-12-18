export type PitchResult = { frequency: number; clarity: number }

/**
 * 自己相関を使う単音向けのピッチ検出器です。
 * 入力を2サンプルごとに間引き、認識負荷を抑えながら55〜1200Hzを探索します。
 * silence（十分な振幅なし）や、局所的な相関ピークを求められない場合はnullを返します。
 */
export function detectPitch(input: Float32Array, sampleRate: number): PitchResult | null {
  // Decimate by two to keep the analysis lightweight on mobile Safari.
  const size = Math.floor(input.length / 2)
  const data = new Float32Array(size)
  let rms = 0
  let mean = 0
  for (let i = 0; i < size; i++) { data[i] = input[i * 2]; rms += data[i] * data[i]; mean += data[i] }
  rms = Math.sqrt(rms / size)
  if (rms < 0.008) return null
  mean /= size
  sampleRate /= 2

  const minLag = Math.max(2, Math.floor(sampleRate / 1200))
  const maxLag = Math.min(Math.floor(sampleRate / 55), Math.floor(size / 2))
  const corr = new Float32Array(maxLag + 1)
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0, aa = 0, bb = 0
    for (let i = 0; i < size - lag; i++) {
      const a = data[i] - mean, b = data[i + lag] - mean
      sum += a * b; aa += a * a; bb += b * b
    }
    corr[lag] = sum / Math.sqrt((aa * bb) || 1)
  }
  let bestLag = -1
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corr[lag] > 0.82 && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) { bestLag = lag; break }
  }
  if (bestLag < 0) return null
  const left = corr[bestLag - 1], center = corr[bestLag], right = corr[bestLag + 1]
  const denom = left - 2 * center + right
  const shift = denom === 0 ? 0 : Math.max(-1, Math.min(1, 0.5 * (left - right) / denom))
  const frequency = sampleRate / (bestLag + shift)
  if (!Number.isFinite(frequency) || frequency < 55 || frequency > 1200) return null
  return { frequency, clarity: center }
}
