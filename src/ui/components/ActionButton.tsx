/**
 * Nút bấm dùng chung — mô phỏng MaterialButton (filled / outlined) của bản Kotlin.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, type ViewStyle, type TextStyle } from 'react-native';
import { colors, radius } from '../theme/theme';

interface Props {
  title: string;
  onPress?: () => void;
  variant?: 'filled' | 'outlined' | 'white';
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  height?: number;
  fontSize?: number;
}

export function ActionButton({
  title,
  onPress,
  variant = 'filled',
  disabled,
  style,
  textStyle,
  height = 48,
  fontSize = 14,
}: Props) {
  const outlined = variant === 'outlined';
  const white = variant === 'white';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.base,
        { height },
        outlined && styles.outlined,
        white && styles.white,
        !outlined && !white && styles.filled,
        (disabled || pressed) && styles.dim,
        style,
      ]}
    >
      <Text
        style={[
          styles.text,
          { fontSize },
          outlined && styles.textPrimary,
          white && styles.textPrimary,
          !outlined && !white && styles.textWhite,
          textStyle,
        ]}
        numberOfLines={1}
      >
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.buttonSmall,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  filled: { backgroundColor: colors.primary },
  outlined: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.surfaceStroke,
  },
  white: { backgroundColor: colors.white },
  dim: { opacity: 0.6 },
  text: { fontWeight: '700' },
  textWhite: { color: colors.white },
  textPrimary: { color: colors.primary },
});
