// Unit tests for src/voice.js with a fake SpeechRecognition that mimics iOS Safari quirks.
import assert from 'node:assert/strict'
import { createVoiceInput } from '../src/voice.js'

function harness() {
  const timers = []
  const instances = []
  class FakeSR {
    constructor() { this.started = false; instances.push(this) }
    start() { if (this.started) throw Object.assign(new Error('x'), { name: 'InvalidStateError' }); this.started = true }
    stop() { this.stopCalled = true }
    abort() { this.aborted = true }
    emit(results) {
      this.onresult({ results: results.map(([t, f]) => Object.assign([{ transcript: t }], { isFinal: f })) })
    }
  }
  const out = { transcripts: [], errors: [], states: [] }
  const v = createVoiceInput({
    SR: FakeSR,
    onTranscript: t => out.transcripts.push(t),
    onError: e => out.errors.push(e),
    onStateChange: l => out.states.push(l),
    synth: { speaking: false, pending: false, cancel() { throw new Error('should not cancel') } },
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t },
    clearTimer: t => { if (t) t.live = false },
  })
  const fire = ms => timers.filter(t => t.live && t.ms === ms).forEach(t => { t.live = false; t.fn() })
  return { v, instances, out, fire }
}

let n = 0
function test(name, fn) { fn(); n++; console.log('ok', name) }

test('interim-only result (iOS never marks final) is used on end', () => {
  const { v, instances, out } = harness()
  v.start()
  const r = instances[0]
  assert.equal(r.interimResults, true)
  r.emit([['1 cup flour', false]])
  r.onend()
  assert.deepEqual(out.transcripts, ['1 cup flour'])
  assert.deepEqual(out.states, [true, false])
})

test('final result is used', () => {
  const { v, instances, out } = harness()
  v.start(); instances[0].emit([['2 tbsp sugar', true]]); instances[0].onend()
  assert.deepEqual(out.transcripts, ['2 tbsp sugar'])
})

test('silence after speech stops the mic, and a missing end event still finishes', () => {
  const { v, instances, out, fire } = harness()
  v.start(); instances[0].emit([['half a cup', false]])
  fire(1200)
  assert.ok(instances[0].stopCalled)
  fire(1500)   // iOS never sent `end`
  assert.deepEqual(out.transcripts, ['half a cup'])
  assert.equal(v.listening, false)
})

test('each tap uses a fresh instance, so a second tap cannot throw InvalidStateError', () => {
  const { v, instances, out } = harness()
  v.start(); instances[0].onend()
  v.start()
  assert.equal(instances.length, 2)
  instances[1].emit([['3 eggs', true]]); instances[1].onend()
  assert.deepEqual(out.transcripts, ['3 eggs'])
  assert.deepEqual(out.errors, ['no-speech'])
})

test('nothing heard reports no-speech; permission denial reports not-allowed', () => {
  const a = harness(); a.v.start(); a.instances[0].onend()
  assert.deepEqual(a.out.errors, ['no-speech'])
  const b = harness(); b.v.start(); b.instances[0].onerror({ error: 'not-allowed' }); b.instances[0].onend()
  assert.deepEqual(b.out.errors, ['not-allowed'])
})

test('user stop keeps what was heard and ends only once', () => {
  const { v, instances, out, fire } = harness()
  v.start(); instances[0].emit([['1 cup', true], [' milk', false]])
  v.stop(); instances[0].onend(); fire(1500)
  assert.deepEqual(out.transcripts, ['1 cup milk'])
  assert.deepEqual(out.states, [true, false])
})

console.log(`${n} voice tests passed`)
