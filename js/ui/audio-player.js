/* =========================================================================
   audio-player.js — plays a note's recording (▶ Play / ■ Stop).

   One recording plays at a time. Screens draw the button with
   isPlaying(audioId) and call togglePlay(audioId, onChange); onChange is
   called when playback starts or ends, so the screen can redraw.
   ========================================================================= */

import * as repo from '../storage/repository.js';

let audioEl = null;
let playingId = null;
let objectUrl = null;

export const isPlaying = (audioId) => !!audioId && playingId === audioId;

export function stopPlaying() {
  if (audioEl) { audioEl.onended = audioEl.onerror = null; audioEl.pause(); }
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  audioEl = null;
  objectUrl = null;
  playingId = null;
}

/** Start playing a recording, or stop it if it is already playing. */
export async function togglePlay(audioId, onChange = () => {}) {
  if (playingId === audioId) { stopPlaying(); onChange(); return; }
  stopPlaying();
  const rec = await repo.getAudio(audioId);
  if (!rec) throw new Error('This recording is no longer on this device.');
  objectUrl = URL.createObjectURL(rec.blob);
  audioEl = new Audio(objectUrl);
  playingId = audioId;
  const end = () => { stopPlaying(); onChange(); };
  audioEl.onended = end;
  audioEl.onerror = end;
  onChange();
  try {
    await audioEl.play();
  } catch (e) {
    end();
    throw new Error('Could not play this recording.');
  }
}
