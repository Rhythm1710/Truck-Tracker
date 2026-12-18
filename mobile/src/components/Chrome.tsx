import React from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, font, shadow } from '../theme';
import { haptics } from '../lib/haptics';

const pressed = { opacity: 0.72 };
const disabledOpacity = { opacity: 0.45 };

export function SheetHandle({ marginBottom = 14 }: { marginBottom?: number }) {
  return (
    <View
      accessibilityElementsHidden
      style={{
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: colors.handle,
        alignSelf: 'center',
        marginBottom,
      }}
    />
  );
}

export function EmptyNote({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ alignItems: 'center', paddingTop: 48, paddingHorizontal: 24, gap: 8 }}>
      <Text
        maxFontSizeMultiplier={1.3}
        style={{ fontFamily: font.semibold, fontSize: 15, color: colors.mute, textAlign: 'center' }}
      >
        {title}
      </Text>
      <Text
        maxFontSizeMultiplier={1.4}
        style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, textAlign: 'center', lineHeight: 18 }}
      >
        {body}
      </Text>
    </View>
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  flex?: number;
}

export function PrimaryButton({ label, onPress, disabled, flex }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed: down }) => [
        buttonBase,
        { backgroundColor: colors.red, flex },
        (down || disabled) && (disabled ? disabledOpacity : pressed),
      ]}
    >
      <Text maxFontSizeMultiplier={1.2} style={primaryText}>{label}</Text>
    </Pressable>
  );
}

export function GhostButton({ label, onPress, disabled, flex }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed: down }) => [
        buttonBase,
        {
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.ghost,
          flex,
        },
        (down || disabled) && (disabled ? disabledOpacity : pressed),
      ]}
    >
      <Text maxFontSizeMultiplier={1.2} style={ghostText}>{label}</Text>
    </Pressable>
  );
}

export function RoundButton({
  label,
  onPress,
  size = 44,
  tone = 'card',
  children,
}: {
  label: string;
  onPress: () => void;
  size?: number;
  tone?: 'card' | 'red';
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed: down }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tone === 'red' ? colors.red : colors.card,
          alignItems: 'center',
          justifyContent: 'center',
          ...shadow.card,
        },
        down && pressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count: number }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View style={{
      flexDirection: 'row',
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 4,
      alignSelf: 'flex-start',
      ...shadow.card,
    }}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={`${option.label} ${option.count}`}
            accessibilityState={{ selected: on }}
            onPress={() => {
              haptics.tap();
              onChange(option.value);
            }}
            style={({ pressed: down }) => [{
              height: 32,
              paddingHorizontal: 13,
              borderRadius: 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              backgroundColor: on ? colors.ink : 'transparent',
            }, down && pressed]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{ fontFamily: font.semibold, fontSize: 13, color: on ? '#fff' : colors.ink2 }}
            >
              {option.label}
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontFamily: font.medium,
                fontSize: 13,
                color: on ? colors.white60 : colors.mute,
              }}
            >
              {option.count}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function TextTabs<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: 'row', gap: 22 }, style]}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={option.label}
            onPress={() => {
              haptics.tap();
              onChange(option.value);
            }}
            style={{ paddingBottom: 8 }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{ fontFamily: font.semibold, fontSize: 15, color: on ? colors.ink : colors.mute }}
            >
              {option.label}
            </Text>
            {on ? (
              <View style={{
                position: 'absolute',
                left: 0,
                bottom: 0,
                width: 18,
                height: 2,
                borderRadius: 1,
                backgroundColor: colors.red,
              }}
              />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const buttonBase: ViewStyle = {
  height: 50,
  borderRadius: 25,
  alignItems: 'center',
  justifyContent: 'center',
  paddingHorizontal: 16,
};

const primaryText = {
  fontFamily: font.semibold,
  fontSize: 15,
  color: '#fff',
};

const ghostText = {
  fontFamily: font.semibold,
  fontSize: 15,
  color: colors.ink,
};
