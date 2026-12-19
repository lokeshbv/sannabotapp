/**
 * WakeWordService – activation bridge with two interchangeable providers.
 *
 *  - 'push-to-talk' (default, free): hardware media buttons (headset/car) and
 *    a double-press of either volume key while Sanna is in the foreground.
 *    No account, no access key, no network required.
 *  - 'picovoice' (optional): original Porcupine "Hey Sanna" hotword. Needs a
 *    Picovoice access key, which as of 2026 is no longer free - kept only for
 *    users who already have one.
 *
 * Both paths emit the same `wake_word_detected` event, so callers don't need
 * to know which one is active.
 */
import WakeWordModule, { WakeWordEvents } from '../native/WakeWordModule';
import { DebugLogger } from '../agent/debug-logger';

export type WakeWordMode = 'push-to-talk' | 'picovoice';

type WakeWordCallback = (keyword: string) => void;

export class WakeWordService {
  private onDetected: WakeWordCallback | null = null;
  private detectedSub: ReturnType<typeof WakeWordEvents.addListener> | null = null;
  private errorSub: ReturnType<typeof WakeWordEvents.addListener> | null = null;
  private isActive = false;
  private mode: WakeWordMode = 'push-to-talk';

  /**
   * Start listening. Pass a non-empty `accessKey` to select Picovoice;
   * otherwise the free push-to-talk provider is used.
   */
  async start(
    onDetected: WakeWordCallback,
    accessKey?: string | null,
    keywordPath?: string,
  ): Promise<void> {
    if (this.isActive) return;

    const mode: WakeWordMode = accessKey?.trim() ? 'picovoice' : 'push-to-talk';
    this.mode = mode;
    this.onDetected = onDetected;

    this.detectedSub = WakeWordEvents.addListener(
      'wake_word_detected',
      (event: { keyword: string; timestamp: number }) => {
        DebugLogger.add('info', 'WakeWord', `Detected via ${event.keyword}`);
        this.onDetected?.(event.keyword);
      },
    );

    this.errorSub = WakeWordEvents.addListener(
      'wake_word_error',
      (event: { error: string }) => {
        DebugLogger.add('error', 'WakeWord', `Error: ${event.error}`);
      },
    );

    try {
      if (mode === 'picovoice') {
        await WakeWordModule.startListening(accessKey as string, keywordPath ?? null);
      } else {
        await WakeWordModule.startPushToTalk();
      }
      this.isActive = true;
      DebugLogger.add('info', 'WakeWord', `Started (${mode})`);
    } catch (error) {
      this.detectedSub?.remove();
      this.errorSub?.remove();
      this.detectedSub = null;
      this.errorSub = null;
      this.onDetected = null;
      throw error;
    }
  }

  /** Stop the active provider. */
  async stop(): Promise<void> {
    if (!this.isActive) return;

    this.detectedSub?.remove();
    this.detectedSub = null;
    this.errorSub?.remove();
    this.errorSub = null;
    this.onDetected = null;

    if (this.mode === 'picovoice') {
      await WakeWordModule.stopListening();
    } else {
      await WakeWordModule.stopPushToTalk();
    }
    this.isActive = false;
    DebugLogger.add('info', 'WakeWord', `Stopped (${this.mode})`);
  }

  /** Manually trigger the wake flow (notification action / debug button). */
  async triggerManually(): Promise<void> {
    try {
      await WakeWordModule.triggerManually();
    } catch {
      // Native module unavailable (e.g. tests) - fall back to direct callback.
      this.onDetected?.('manual');
    }
  }

  isRunning(): boolean {
    return this.isActive;
  }

  getMode(): WakeWordMode {
    return this.mode;
  }
}
