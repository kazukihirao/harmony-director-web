import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

async function loadTypeScript(file) {
  const source = await readFile(new URL(`../src/${file}.ts`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const { updatePeakHold, harmonicForBand } = await loadTypeScript('spectrum')
const { detectPitch } = await loadTypeScript('tuner')

test('peak hold retains each band for three seconds, then decays and follows new peaks', () => {
  const peaks = new Float32Array(2)
  const times = new Float64Array(2)
  updatePeakHold(peaks, times, Uint8Array.of(200, 80), 1000, 1000)
  updatePeakHold(peaks, times, Uint8Array.of(20, 100), 3999, 1000)
  assert.deepEqual([...peaks], [200, 100])
  updatePeakHold(peaks, times, Uint8Array.of(20, 50), 4500, 3999)
  assert.deepEqual([...peaks], [165, 100])
  updatePeakHold(peaks, times, Uint8Array.of(190, 50), 5000, 4500)
  assert.deepEqual([...peaks], [190, 100])
  updatePeakHold(peaks, times, Uint8Array.of(20, 50), 8500, 5000)
  assert.deepEqual([...peaks], [155, 50])
})

test('selected hold duration controls decay, including changes while holding', () => {
  for (const seconds of [5, 10, 15, 20, 25, 30]) {
    const peaks = new Float32Array(1)
    const times = new Float64Array(1)
    updatePeakHold(peaks, times, Uint8Array.of(200), 1000, 1000, seconds * 1000)
    updatePeakHold(peaks, times, Uint8Array.of(20), 1000 + seconds * 1000, 1000, seconds * 1000)
    assert.equal(peaks[0], 200, `${seconds}秒まで保持`)
    updatePeakHold(peaks, times, Uint8Array.of(20), 1500 + seconds * 1000, 1000 + seconds * 1000, seconds * 1000)
    assert.equal(peaks[0], 165, `${seconds}秒経過後に減衰`)
  }
  const peaks = Float32Array.of(200)
  const times = Float64Array.of(1000)
  updatePeakHold(peaks, times, Uint8Array.of(20), 5000, 4000, 10000)
  assert.equal(peaks[0], 200)
  updatePeakHold(peaks, times, Uint8Array.of(20), 7000, 5000, 5000)
  assert.equal(peaks[0], 130)
})

test('identifies fundamental and integer harmonic positions at band boundaries', () => {
  assert.equal(harmonicForBand(430, 450, 440), 1)
  assert.equal(harmonicForBand(880, 900, 440), 2)
  assert.equal(harmonicForBand(800, 880, 440), null)
  assert.equal(harmonicForBand(900, 1000, 440), null)
  assert.equal(harmonicForBand(430, 450, null), null)
})

test('existing pitch detector finds a fundamental in a harmonic-rich single tone and rejects silence', () => {
  const sampleRate = 48000
  const signal = Float32Array.from({ length: 4096 }, (_, i) =>
    0.3 * Math.sin(2 * Math.PI * 220 * i / sampleRate) +
    0.2 * Math.sin(2 * Math.PI * 440 * i / sampleRate) +
    0.1 * Math.sin(2 * Math.PI * 660 * i / sampleRate))
  const pitch = detectPitch(signal, sampleRate)
  assert.ok(pitch && Math.abs(pitch.frequency - 220) < 1)
  assert.equal(detectPitch(new Float32Array(4096), sampleRate), null)
})
