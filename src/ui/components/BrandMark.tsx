import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme/theme';

/** Ô dấu thập "✚" — tương đương TextView nền primary có bg_brand_mark trong bản Kotlin. */
export function BrandMark({ size = 56, fontSize = 30 }: { size?: number; fontSize?: number }) {
  return (
    <View style={[styles.box, { width: size, height: size, borderRadius: size === 56 ? radius.brandMark : radius.brandMark }]}>
      <Text style={[styles.cross, { fontSize }]}>✚</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  cross: { color: colors.white, fontWeight: '700' },
});
