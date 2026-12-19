import React from 'react';
import { Switch, Text, TouchableOpacity, View } from 'react-native';
import { ApiKeyInput } from '../components/ApiKeyInput';
import { SettingRow } from '../components/SettingRow';
import { t } from '../../../i18n';

export type WakeWordMode = 'push-to-talk' | 'picovoice';

interface WakeWordSectionProps {
  wakeWordEnabled: boolean;
  onWakeWordToggle: (enabled: boolean) => void;
  wakeWordMode: WakeWordMode;
  onWakeWordModeChange: (mode: WakeWordMode) => void;
  wakeWordKey: string;
  onWakeWordKeyChange: (key: string) => void;
}

const MODES: WakeWordMode[] = ['push-to-talk', 'picovoice'];

export function WakeWordSection({
  wakeWordEnabled,
  onWakeWordToggle,
  wakeWordMode,
  onWakeWordModeChange,
  wakeWordKey,
  onWakeWordKeyChange,
}: WakeWordSectionProps): React.JSX.Element {
  return (
    <>
      <SettingRow
        label={t('settings.wakeWord.label')}
        description={t('settings.wakeWord.description')}>
        <Switch
          value={wakeWordEnabled}
          onValueChange={onWakeWordToggle}
          trackColor={{ false: '#3A3A3C', true: '#007AFF' }}
          thumbColor="#FFFFFF"
        />
      </SettingRow>
      {wakeWordEnabled && (
        <View className="px-4 pb-4">
          <Text className="text-label-secondary text-xs font-medium mb-2">
            {t('settings.wakeWord.modeLabel')}
          </Text>
          <View className="flex-row gap-2">
            {MODES.map(mode => (
              <TouchableOpacity
                key={mode}
                onPress={() => onWakeWordModeChange(mode)}
                className={`flex-1 rounded-lg py-2.5 px-3 border ${
                  wakeWordMode === mode
                    ? 'bg-accent border-accent'
                    : 'bg-surface-tertiary border-surface-tertiary'
                }`}>
                <Text
                  className={`text-sm font-medium text-center ${
                    wakeWordMode === mode ? 'text-white' : 'text-label-primary'
                  }`}>
                  {t(
                    mode === 'push-to-talk'
                      ? 'settings.wakeWord.mode.pushToTalk'
                      : 'settings.wakeWord.mode.picovoice',
                  )}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text className="text-label-secondary text-xs mt-2">
            {t(
              wakeWordMode === 'push-to-talk'
                ? 'settings.wakeWord.pushToTalkHint'
                : 'settings.wakeWord.picovoiceHint',
            )}
          </Text>
          {wakeWordMode === 'picovoice' && (
            <View className="mt-3">
              <ApiKeyInput
                label={t('settings.wakeWord.keyLabel')}
                value={wakeWordKey}
                onChange={onWakeWordKeyChange}
                placeholder="Picovoice AccessKey..."
                visible={true}
              />
            </View>
          )}
        </View>
      )}
    </>
  );
}
