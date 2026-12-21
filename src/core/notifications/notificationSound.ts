let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Synthesizes a clean, pleasant two-tone notification chime (D5 -> A5)
 * using the Web Audio API with zero external audio file dependencies.
 */
export function playNotificationChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes: Array<{ freq: number; start: number; duration: number; peak: number }> = [
      { freq: 587.33, start: now, duration: 0.28, peak: 0.16 }, // D5
      { freq: 880.0, start: now + 0.11, duration: 0.42, peak: 0.18 }, // A5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const overtoneGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, note.start);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(note.freq * 2, note.start);
      overtoneGain.gain.setValueAtTime(0.18, note.start);

      gain.gain.setValueAtTime(0.0001, note.start);
      gain.gain.linearRampToValueAtTime(note.peak, note.start + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.duration);

      osc.connect(gain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(note.start);
      overtone.start(note.start);
      osc.stop(note.start + note.duration + 0.02);
      overtone.stop(note.start + note.duration + 0.02);
    }
  } catch {
    // Ignore audio errors when autoplay is blocked or no audio device is attached
  }
}
