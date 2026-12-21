/**
 * Một dòng bản ghi — tương đương RecordsAdapter.onBindViewHolder + item_record.xml.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RecordRow } from '../../core/types';
import { colors, radius } from '../theme/theme';
import { ActionButton } from './ActionButton';

interface Props {
  row: RecordRow;
  onDelete: (row: RecordRow) => void;
}

export const RecordItem = React.memo(function RecordItem({ row, onDelete }: Props) {
  const seal = row.seal === true
    ? ' · 🔒 hash thời gian hợp lệ'
    : row.seal === false
      ? ' · ⚠️ hash thời gian KHÔNG khớp'
      : '';
  return (
    <View style={styles.card}>
      <View style={styles.content}>
        <View style={styles.textCol}>
          <Text style={styles.original} numberOfLines={8}>
            {row.original}
          </Text>
          <Text style={styles.meta} numberOfLines={2}>
            {`${row.device} · nguồn: ${row.source}${seal}`}
          </Text>
          <Text style={styles.times}>{row.timesText}</Text>
        </View>
        <ActionButton
          title="Xoá"
          variant="outlined"
          onPress={() => onDelete(row)}
          height={38}
          fontSize={11}
          style={styles.deleteBtn}
          textStyle={{ color: colors.danger, fontWeight: '400' }}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.cardSmall,
    borderWidth: 1,
    borderColor: colors.surfaceStroke,
    marginBottom: 9,
  },
  content: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  textCol: { flex: 1 },
  original: { fontSize: 14, lineHeight: 20, color: colors.ink },
  meta: { fontSize: 11, color: colors.primary, marginTop: 8 },
  times: { fontSize: 10, color: colors.gray, lineHeight: 14, marginTop: 4 },
  deleteBtn: { marginLeft: 8, paddingHorizontal: 10 },
});
