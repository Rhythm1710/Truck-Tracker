/**
 * Status is a dot plus a word. The word is always ink2, never the dot colour.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { colors, dotColor, font, type Status } from '../theme';

interface Props {
  status: Status;
  /** Summary legend: 6px dot, 12px mute text. The caller supplies the words. */
  legend?: boolean;
}

export function StatusLabel({ status, legend = false }: Props) {
  const dot = legend ? 6 : 7;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      accessibilityRole="text"
      accessibilityLabel={status}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: dotColor(status) }}
      />
      <Text
        maxFontSizeMultiplier={1.3}
        style={{
          fontFamily: font.medium,
          fontSize: legend ? 12 : 13,
          color: legend ? colors.mute : colors.ink2,
        }}
      >
        {status}
      </Text>
    </View>
  );
}
