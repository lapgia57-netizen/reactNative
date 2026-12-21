import React from 'react';
import { StyleSheet, TextInput, type TextInputProps } from 'react-native';
import { colors, radius } from '../theme/theme';

/** Ô nhập nền background, viền surface_stroke, bo 12 — tương đương bg_input + EditText. */
export function Input(props: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={colors.gray}
      {...props}
      style={[styles.input, props.multiline && styles.multiline, props.style]}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.surfaceStroke,
    borderRadius: radius.input,
    paddingHorizontal: 14,
    color: colors.ink,
    fontSize: 14,
  },
  multiline: { padding: 12, textAlignVertical: 'top' },
});
