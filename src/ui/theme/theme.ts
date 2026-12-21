/**
 * Màu & kiểu chữ — giữ nguyên bảng màu/kiểu dáng từ colors.xml, themes.xml, các layout gốc.
 */
export const colors = {
  primary: '#147D73',
  secondary: '#0E5E58',
  danger: '#C94F5D',
  gray: '#71818A',
  background: '#F3F7F6',
  white: '#FFFFFF',
  ink: '#19343B',
  mint: '#C8F1E8',
  surfaceStroke: '#E2EBE9',
  previewBg: '#F1F5F9',
} as const;

export const radius = {
  brandMark: 18,
  card: 22,
  cardSmall: 17,
  cardInner: 18,
  input: 12,
  button: 14,
  buttonSmall: 12,
  smallButton: 10,
} as const;

export const spacing = {
  page: 24,
  card: 22,
  cardSmall: 14,
  screenHorizontal: 18,
  screenTop: 14,
  screenBottom: 10,
  listHorizontal: 14,
  listTop: 10,
  listBottom: 20,
} as const;

export const textStyles = {
  brandTitle: { fontSize: 22, fontWeight: '700' as const, color: colors.ink },
  brandSub: { fontSize: 14, color: colors.gray, marginTop: 3 },
  welcome: { fontSize: 28, fontWeight: '700' as const, color: colors.ink },
  welcomeSub: {
    fontSize: 15,
    color: colors.gray,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 24,
  },
  label: { fontSize: 13, fontWeight: '700' as const, color: colors.ink },
  hint: { fontSize: 12, color: colors.gray },
  error: { fontSize: 13, color: colors.danger, marginTop: 12 },
} as const;
