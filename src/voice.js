// Speech input that works on iOS Safari as well as desktop Chrome.
//
// iOS Safari's webkitSpeechRecognition differs from Chrome in ways that made the
// old one-shot setup (single shared instance, interimResults=false) record
// nothing most of the time:
//   * With interimResults=false it often ends without ever firing `result`, or
//     never marks a result final. We ask for interim results, keep the latest
//     transcript, and use it when the session ends.
//   * It often keeps the mic open after the speaker stops. We stop it ourselves
//     after a short silence once some speech has been heard, and after a hard cap.
//   * Reusing one instance across taps is flaky, and start() on an instance that
//     has not finished ending throws InvalidStateError. We create a fresh
//     instance per tap and abort any old one.
//   * Cancelling speechSynthesis when nothing is speaking still touches the
//     audio session; we only cancel when it is actually speaking.

const FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture'])

// Join result segments. iOS Safari sometimes repeats earlier text in a later
// segment ("1 cup" then "1 cup flour"), so drop segments already covered by a
// neighbour instead of concatenating them.
export function joinResults(parts) {
  const out = []
  for (const raw of parts) {
    const t = raw.trim().replace(/\s+/g, ' ')
    if (!t) continue
    const prev = out[out.length - 1]
    if (prev !== undefined) {
      const a = prev.toLowerCase(), b = t.toLowerCase()
      if (b.startsWith(a)) { out[out.length - 1] = t; continue }
      if (a.includes(b)) continue
    }
    out.push(t)
  }
  return out.join(' ')
}

export function createVoiceInput({
  SR,
  onTranscript,               // (text) => void, called once per session with the final text
  onStateChange = () => {},   // (listening: boolean) => void
  onError = () => {},         // (code: string) => void
  lang = 'en-US',
  silenceMs = 2000,
  maxMs = 10000,
  synth = (typeof window !== 'undefined' ? window.speechSynthesis : undefined),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let session = null
  let lastRec = null   // kept after a session ends, so a lingering recognizer can be aborted

  function finish(s) {
    if (s.done) return
    s.done = true
    clearTimer(s.silenceTimer)
    clearTimer(s.maxTimer)
    if (session === s) session = null
    onStateChange(false)
    const text = joinResults([s.finalText, s.interimText])
    if (text) onTranscript(text)
    else if (s.error && s.error !== 'aborted') onError(s.error)
    else if (!s.error && !s.stoppedByUser) onError('no-speech')
  }

  // Release the mic for real and finish, without waiting for `end`.
  function hardStop(s) {
    if (s.done) return
    const rec = s.rec
    rec.onresult = rec.onend = rec.onerror = null
    try { rec.abort() } catch { /* already ended */ }
    finish(s)
  }

  function stopSession(s) {
    try { s.rec.stop() } catch { /* already ended */ }
    // Some iOS versions never fire `end` after stop(); release the mic ourselves.
    setTimer(() => hardStop(s), 2000)
  }

  function start() {
    if (session) abort()
    if (lastRec) {
      lastRec.onresult = lastRec.onend = lastRec.onerror = null
      try { lastRec.abort() } catch { /* already ended */ }
    }
    if (synth?.speaking || synth?.pending) synth.cancel()

    const rec = new SR()
    rec.lang = lang
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1

    const s = { rec, finalText: '', interimText: '', error: null, done: false,
                stoppedByUser: false, silenceTimer: null, maxTimer: null }
    session = s
    lastRec = rec

    rec.onresult = (e) => {
      const finals = []
      const interims = []
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i]
        const t = r[0]?.transcript ?? ''
        ;(r.isFinal ? finals : interims).push(t)
      }
      s.finalText = joinResults(finals)
      s.interimText = joinResults(interims)
      // Restart the silence countdown whenever new words arrive.
      clearTimer(s.silenceTimer)
      s.silenceTimer = setTimer(() => stopSession(s), silenceMs)
    }
    rec.onerror = (e) => {
      s.error = e?.error || 'unknown'
      // iOS sometimes fires `error` and never `end`. Permission and hardware
      // errors can't recover, so report them now; otherwise give `end` a moment.
      if (FATAL.has(s.error)) hardStop(s)
      else setTimer(() => hardStop(s), 500)
    }
    rec.onend = () => finish(s)

    try {
      rec.start()
    } catch (err) {
      session = null
      s.done = true
      onError(err?.name || 'start-failed')
      return
    }
    s.maxTimer = setTimer(() => stopSession(s), maxMs)
    onStateChange(true)
  }

  // User tapped stop: end the session and keep what was heard.
  function stop() {
    if (!session) return
    session.stoppedByUser = true
    stopSession(session)
  }

  // Throw the session away without using its transcript.
  function abort() {
    const s = session
    if (!s) return
    s.finalText = ''
    s.interimText = ''
    s.error = 'aborted'
    try { s.rec.abort() } catch { /* already ended */ }
    finish(s)
  }

  return { start, stop, abort, get listening() { return !!session } }
}
