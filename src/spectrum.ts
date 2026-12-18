/** スペクトラム表示でピークホールドを開始する既定時間（ミリ秒）。 */
export const PEAK_HOLD_MS = 3000

/** ピークホールド終了後に1秒あたり減衰させる値（FFTビンの0〜255）。 */
const PEAK_DECAY_PER_SECOND = 70

/**
 * 各周波数帯のピークを更新し、保持時間を経過したピークを徐々に減衰させます。
 * 現在の値がピークを上回った場合はその時刻を記録し、ピークホールドを更新します。
 */
export function updatePeakHold(
  peaks: Float32Array,
  peakTimes: Float64Array,
  values: Uint8Array,
  now: number,
  previousTime: number,
  holdMs = PEAK_HOLD_MS
) {
  for (let i = 0; i < values.length; i++) {
    if (values[i] >= peaks[i]) {
      peaks[i] = values[i]
      peakTimes[i] = now
    } else {
      const decayStart = Math.max(previousTime, peakTimes[i] + holdMs)
      const decaySeconds = Math.max(0, now - decayStart) / 1000
      peaks[i] = Math.max(values[i], peaks[i] - PEAK_DECAY_PER_SECOND * decaySeconds)
    }
  }
}

/**
 * 基音周波数を基準に、指定した周波数帯に含まれる倍音次数を返します。
 * 値は整数倍音の次数（基音が1倍音）で、帯域内に整数倍音がなければnullです。
 */
export function harmonicForBand(low: number, high: number, fundamental: number | null): number | null {
  if (fundamental === null || fundamental <= 0) return null
  const harmonic = Math.max(1, Math.ceil(low / fundamental))
  return harmonic * fundamental < high ? harmonic : null
}
