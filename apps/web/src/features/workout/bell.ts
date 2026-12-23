/** Two short beeps at the end of a rest. A phone without sound just stays silent. */
export class Bell {
  private context?: AudioContext;

  /** Has to be called in a tap at least once; iOS keeps a page silent until then. */
  wake(): void {
    try {
      this.context ??= new AudioContext();
      // Locking the phone or a call pauses it.
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
    } catch {
      // No sound here.
    }
  }

  ring(): void {
    // A paused one would ring whenever it goes on, which is too late.
    if (this.context?.state !== 'running') return;
    this.beep(this.context, 0);
    this.beep(this.context, 0.22);
  }

  private beep(context: AudioContext, delay: number): void {
    const at = context.currentTime + delay;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = 880;
    // In and out softly, or it clicks.
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.4, at + 0.01);
    volume.gain.linearRampToValueAtTime(0, at + 0.15);
    tone.connect(volume).connect(context.destination);
    tone.start(at);
    tone.stop(at + 0.16);
  }
}
