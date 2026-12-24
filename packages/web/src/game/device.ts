// Things the game asks of the phone or computer: sounds, keeping the screen awake, and copying text.

import { useEffect, useState } from "react";

// Sounds. They are made in code (soft sine tones), so there are no sound files to load.

const SOUND_KEY = "weirdy.sound";
let audio: AudioContext | null = null;

function soundStored(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Whether sounds are on (remembered on this device; on to begin with), and a way to change it. */
export function useSoundSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(soundStored);
  return [
    on,
    (next: boolean) => {
      try {
        localStorage.setItem(SOUND_KEY, next ? "on" : "off");
      } catch {
        // Not remembered, but still changed for now.
      }
      setOn(next);
    },
  ];
}

/**
 * Phones only let a page play sound after the person has touched it, and iPhones pause a page's
 * sound again after the screen dims, a notification, or switching apps. So the sound system is
 * started, or woken up, on every touch, click or key press, and when the page comes back into
 * view. (iPhones don't count "pointerdown" or "touchstart" as a touch that allows sound, so the
 * events listened to are the ones they do count.)
 */
export function prepareSound(): void {
  const wake = () => {
    try {
      audio ??= new AudioContext();
      if (audio.state !== "running") void audio.resume().catch(() => {});
    } catch {
      // No sound on this browser.
    }
  };
  for (const event of ["touchend", "click", "keydown"]) document.addEventListener(event, wake, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && audio) void audio.resume().catch(() => {});
  });
}

/** Plays notes one after another: [frequency in Hz, start in seconds]. */
function play(notes: [number, number][], length = 0.22): void {
  if (!audio) return;
  if (audio.state === "running") {
    schedule(audio, notes, length);
    return;
  }
  // Paused by the phone: try to wake it (allowed once the page has been touched), then play.
  const context = audio;
  void context
    .resume()
    .then(() => {
      if (context.state === "running") schedule(context, notes, length);
    })
    .catch(() => {});
}

function schedule(audio: AudioContext, notes: [number, number][], length: number): void {
  const now = audio.currentTime;
  for (const [frequency, start] of notes) {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = "sine";
    tone.frequency.value = frequency;
    // A soft start and a smooth fade, so it's a gentle chime rather than a beep.
    volume.gain.setValueAtTime(0, now + start);
    volume.gain.linearRampToValueAtTime(0.12, now + start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + start + length);
    tone.connect(volume).connect(audio.destination);
    tone.start(now + start);
    tone.stop(now + start + length + 0.05);
  }
}

/** Two rising notes: it's your turn. */
export const playYourTurn = () => play([[659, 0], [880, 0.12]]);

/** Three notes going up: the hand is over. */
export const playHandOver = () => play([[523, 0], [659, 0.14], [784, 0.28]], 0.35);

// Keeping the screen awake during a game. Browsers allow this only on secure (https) pages and on
// this computer's own address; elsewhere it quietly does nothing.

export function useKeepAwake(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      if (document.visibilityState !== "visible" || lock) return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (stopped) void got.release();
        else {
          lock = got;
          got.addEventListener("release", () => {
            if (lock === got) lock = null;
          });
        }
      } catch {
        // Not allowed here (for example on a plain http page, or with low battery).
      }
    };
    // The lock ends when the page is hidden, so it's asked for again when it comes back.
    const onVisible = () => void request();
    document.addEventListener("visibilitychange", onVisible);
    void request();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
      lock = null;
    };
  }, [active]);
}

/**
 * Copies text. The modern way only works on secure (https) pages, so on a plain http page (the
 * Wi-Fi server) it falls back to the older way. Returns whether it worked.
 */
export async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Try the older way.
    }
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  field.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  field.remove();
  return copied;
}

/** Whether the person has asked their device for less motion. */
export const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
