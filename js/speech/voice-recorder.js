/* =========================================================================
   voice-recorder.js — records a voice note and dictates it at the same time.

   How it works (decided after phone tests, see PROJECT_SPEC.md Step 3b):
   - ONE microphone stream is opened on the first recording and kept open
     while the app is open (iPhone refuses to give the microphone back to a
     home-screen app once released; reusing an open one works every time).
     iPhone shows its orange microphone dot meanwhile. If the phone ends the
     stream, a new one is requested.
   - Recording (MediaRecorder) and dictation (the browser's speech
     recognition = Apple dictation on iPhone) run together.
   - Dictation sometimes stops by itself after a pause; it is restarted and
     the text so far is kept.
   - Stops by itself at APP_CONFIG.voiceNoteMaxSeconds.

   Usage:
     const rec = await startRecording({ onText, onTick, onLimit });
     ...
     const { text, audio, errors } = await rec.stop();
       audio = { blob, mime, durationSec } or null

   Tests: in test mode, window.DAYTRACE_FAKE_VOICE = { text, fail, maxSeconds }
   replaces the microphone and dictation (see tests/step3b-voice.tests.js).
   ========================================================================= */

import { APP_CONFIG } from '../config/app-config.js';

let micStream = null; // kept open between recordings

const fake = () => window.DAYTRACE_FAKE_VOICE || null;

function micIsLive() {
  const track = micStream && micStream.getAudioTracks()[0];
  return !!track && track.readyState === 'live';
}

async function getMicrophone() {
  if (micIsLive()) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  return micStream;
}

/** Can this browser record at all? */
export function canRecord() {
  if (fake()) return true;
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

/** Can this browser dictate (speech to text)? */
export function canDictate() {
  if (fake()) return true;
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/** Let go of the microphone (not used on iPhone; see top of file) */
export function releaseMicrophone() {
  if (micStream) micStream.getTracks().forEach((t) => t.stop());
  micStream = null;
}

/**
 * Start a recording. Throws if the microphone cannot be used
 * (e.g. permission denied) — the caller then offers typing instead.
 */
export async function startRecording({ onText = () => {}, onTick = () => {}, onLimit = () => {} } = {}) {
  const f = fake();
  const maxSeconds = (f && f.maxSeconds) || APP_CONFIG.voiceNoteMaxSeconds;
  const started = Date.now();
  const errors = [];
  let stopped = false;

  // ---- timer and limit ----
  const tick = setInterval(() => {
    const secs = Math.floor((Date.now() - started) / 1000);
    onTick(secs, maxSeconds);
    if (secs >= maxSeconds) onLimit();
  }, 250);

  if (f) return startFake(f, { onText, tick, started, errors });

  // ---- recording ----
  const stream = await getMicrophone().catch((e) => { clearInterval(tick); throw e; });
  const chunks = [];
  let recorder = null;
  try {
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.start(); // no timeslice: iPhone hands over the recording on stop
  } catch (e) {
    errors.push('recorder: ' + e);
    recorder = null;
  }

  // ---- dictation ----
  let committed = ''; // text from dictation sessions that already ended
  let current = '';   // text of the running session
  let recognition = null;
  let srEnded = null; // resolves when the running session ends
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const join = (a, b) => [a, b].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

  function startDictation() {
    if (!SR) return;
    try {
      const r = new SR();
      r.lang = APP_CONFIG.speechLanguage;
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (e) => {
        let text = '';
        for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
        current = text.trim();
        onText(join(committed, current));
      };
      r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') errors.push('dictation: ' + e.error); };
      srEnded = new Promise((resolve) => {
        r.onend = () => {
          committed = join(committed, current);
          current = '';
          resolve();
          // Ended by itself after a pause: keep listening
          if (!stopped && Date.now() - started < maxSeconds * 1000) startDictation();
        };
      });
      r.start();
      recognition = r;
    } catch (e) {
      errors.push('dictation: ' + e);
    }
  }
  startDictation();

  return {
    async stop() {
      if (stopped) return null;
      stopped = true;
      clearInterval(tick);
      const durationSec = (Date.now() - started) / 1000;
      // Wait (max 3 s each) for dictation and recorder to hand over their last data
      const waits = [];
      if (recognition && srEnded) {
        try { recognition.stop(); } catch (e) { /* already stopped */ }
        waits.push(Promise.race([srEnded, sleep(3000).then(() => { try { recognition.abort(); } catch (e) { /* ignore */ } })]));
      }
      if (recorder && recorder.state !== 'inactive') {
        const stoppedRec = new Promise((resolve) => { recorder.onstop = resolve; });
        try { recorder.stop(); } catch (e) { errors.push('recorder stop: ' + e); }
        waits.push(Promise.race([stoppedRec.then(() => sleep(100)), sleep(3000)]));
      }
      await Promise.all(waits);
      const mime = recorder ? recorder.mimeType || (chunks[0] && chunks[0].type) || '' : '';
      const blob = chunks.length ? new Blob(chunks, { type: mime }) : null;
      return {
        text: join(committed, current),
        audio: blob ? { blob, mime, durationSec } : null,
        errors,
      };
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Test stand-in: "dictates" f.text word by word, returns a tiny fake recording */
function startFake(f, { onText, tick, started, errors }) {
  if (f.fail) { clearInterval(tick); return Promise.reject(new Error(f.fail)); }
  const words = (f.text || '').split(' ').filter(Boolean);
  let shown = 0;
  const step = setInterval(() => { if (shown < words.length) onText(words.slice(0, ++shown).join(' ')); }, 40);
  let stopped = false;
  return Promise.resolve({
    async stop() {
      if (stopped) return null;
      stopped = true;
      clearInterval(tick);
      clearInterval(step);
      const text = words.slice(0, shown).join(' ');
      const blob = f.noAudio ? null : new Blob(['fake-audio-' + text], { type: 'audio/mp4' });
      return { text, audio: blob ? { blob, mime: 'audio/mp4', durationSec: (Date.now() - started) / 1000 } : null, errors };
    },
  });
}
