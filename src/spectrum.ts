export const PEAK_HOLD_MS = 3000
const PEAK_DECAY_PER_SECOND = 70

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

export function harmonicForBand(low: number, high: number, fundamental: number | null): number | null {
  if (fundamental === null || fundamental <= 0) return null
  const harmonic = Math.max(1, Math.ceil(low / fundamental))
  return harmonic * fundamental < high ? harmonic : null
}
