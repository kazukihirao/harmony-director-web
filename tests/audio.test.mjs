import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/audio.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText
const { ToneEngine } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('volume applies before and after audio initialization', async () => {
  const previousAudioContext = globalThis.AudioContext
  let master
  globalThis.AudioContext = class {
    state = 'running'
    currentTime = 0
    destination = {}
    createGain() {
      master = {
        gain: {
          value: 1,
          setTargetAtTime(value) { this.value = value }
        },
        connect() {}
      }
      return master
    }
    createDynamicsCompressor() {
      return {
        threshold: {}, knee: {}, ratio: {}, attack: {}, release: {},
        connect() {}
      }
    }
  }
  try {
    const engine = new ToneEngine()
    engine.setVolume(0)
    await engine.ready()
    assert.equal(master.gain.value, 0)
    engine.setVolume(2)
    assert.equal(master.gain.value, 2)
    engine.setVolume(0)
    assert.equal(master.gain.value, 0)
  } finally {
    globalThis.AudioContext = previousAudioContext
  }
})
