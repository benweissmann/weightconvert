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

export function createVoiceInput({
  SR,
  onTranscript,               // (text) => void, called once per session with the final text
  onStateChange = () => {},   // (listening: boolean) => void
  onError = () => {},         // (code: string) => void
  lang = 'en-US',
  silenceMs = 1200,
  maxMs = 10000,
  synth = (typeof window !== 'undefined' ? window.speechSynthesis : undefined),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let session = null

  function finish(s) {
    if (s.done) return
    s.done = true
    clearTimer(s.silenceTimer)
    clearTimer(s.maxTimer)
    if (session === s) session = null
    onStateChange(false)
    const text = (s.finalText + ' ' + s.interimText).trim()
    if (text) onTranscript(text)
    else if (s.error && s.error !== 'aborted') onError(s.error)
    else if (!s.error && !s.stoppedByUser) onError('no-speech')
  }

  function stopSession(s) {
    try { s.rec.stop() } catch { /* already ended */ }
    // Some iOS versions never fire `end` after stop(); don't leave the button stuck.
    setTimer(() => finish(s), 1500)
  }

  function start() {
    if (session) abort()
    if (synth?.speaking || synth?.pending) synth.cancel()

    const rec = new SR()
    rec.lang = lang
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1

    const s = { rec, finalText: '', interimText: '', error: null, done: false,
                stoppedByUser: false, silenceTimer: null, maxTimer: null }
    session = s

    rec.onresult = (e) => {
      let finalText = ''
      let interimText = ''
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i]
        const t = r[0]?.transcript ?? ''
        if (r.isFinal) finalText += t
        else interimText += t
      }
      s.finalText = finalText.trim()
      s.interimText = interimText.trim()
      // Restart the silence countdown whenever new words arrive.
      clearTimer(s.silenceTimer)
      s.silenceTimer = setTimer(() => stopSession(s), silenceMs)
    }
    rec.onerror = (e) => { s.error = e?.error || 'unknown' }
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
