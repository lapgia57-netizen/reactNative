/**
 * Component gốc cho Activity PROCESS_TEXT: đọc văn bản đã bôi đen từ native module
 * HoSoYDucProcessText rồi hiển thị ProcessTextScreen.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, NativeModules, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ProcessTextScreen } from './ProcessTextScreen';
import { colors } from '../theme/theme';

interface ProcessTextNative {
  getSelectedText?: () => Promise<string>;
  finishActivity?: () => void;
}

const mod = (NativeModules as unknown as { HoSoYDucProcessText?: ProcessTextNative })
  .HoSoYDucProcessText;

export default function ProcessTextApp() {
  const [text, setText] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        if (mod?.getSelectedText) {setText(await mod.getSelectedText());}
        else {setText('');}
      } catch {
        setText('');
      }
      setReady(true);
    })();
  }, []);

  if (!ready) {
    return (
      <SafeAreaProvider>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.background,
          }}
        >
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ProcessTextScreen
        selectedText={text ?? ''}
        onClose={() => {
          if (mod?.finishActivity) {mod.finishActivity();}
        }}
      />
    </SafeAreaProvider>
  );
}
