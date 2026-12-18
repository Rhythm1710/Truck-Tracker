import React, { useRef } from 'react';
import { Animated, PanResponder, Pressable, Text, View } from 'react-native';
import { colors, font } from '../theme';

/** Swipe left to reveal Delete. Long-press also asks, for accessibility. */
export function SwipeRow({
  children,
  onDelete,
  deleteLabel,
}: {
  children: React.ReactNode;
  onDelete: () => void;
  deleteLabel: string;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => (
      Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2
    ),
    onPanResponderMove: (_, gesture) => {
      x.setValue(Math.min(0, Math.max(-96, gesture.dx)));
    },
    onPanResponderRelease: (_, gesture) => {
      Animated.spring(x, {
        toValue: gesture.dx < -48 ? -88 : 0,
        useNativeDriver: true,
        bounciness: 0,
      }).start();
    },
    onPanResponderTerminate: () => {
      Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    },
  })).current;

  return (
    <View
      style={{ overflow: 'hidden' }}
      accessibilityActions={[{ name: 'delete', label: deleteLabel }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'delete') onDelete();
      }}
    >
      <Pressable
        onPress={onDelete}
        accessibilityRole="button"
        accessibilityLabel={deleteLabel}
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          bottom: 0,
          width: 88,
          backgroundColor: colors.red,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text maxFontSizeMultiplier={1.2} style={{ color: '#fff', fontFamily: font.semibold, fontSize: 13 }}>
          Delete
        </Text>
      </Pressable>
      <Animated.View
        style={{ transform: [{ translateX: x }], backgroundColor: colors.card }}
        {...pan.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}
