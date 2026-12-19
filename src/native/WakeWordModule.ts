/**
 * TypeScript bridge for WakeWordModule native module
 */
import { NativeModules, NativeEventEmitter } from 'react-native';

const { WakeWordModule } = NativeModules;

export interface WakeWordModuleType {
  startListening(accessKey: string, keywordPath: string | null): Promise<string>;
  stopListening(): Promise<string>;
  /** Emit a wake event without any third-party key (for tests/manual trigger). */
  triggerManually(): Promise<string>;
  /** Listen for headset/car media-button presses (free activation). */
  startPushToTalk(): Promise<string>;
  stopPushToTalk(): Promise<string>;
}

export const WakeWordEvents = new NativeEventEmitter(WakeWordModule);

export default WakeWordModule as WakeWordModuleType;
