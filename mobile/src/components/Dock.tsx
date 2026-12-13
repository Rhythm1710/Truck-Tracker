import React from 'react';
import { Pressable, View } from 'react-native';
import { colors, shadow } from '../theme';
import { Icon, type IconName } from './Icon';
import type { TabName } from '../store/ui';

const ITEMS: { tab: TabName; icon: IconName; label: string }[] = [
  { tab: 'Map', icon: 'pin', label: 'Map' },
  { tab: 'Trips', icon: 'route', label: 'Trips' },
  { tab: 'Trucks', icon: 'truck', label: 'Trucks' },
  { tab: 'Fences', icon: 'fence', label: 'Fences' },
  { tab: 'Alerts', icon: 'bell', label: 'Alerts' },
];

export function Dock({
  tab,
  unread,
  bottom,
  onChange,
}: {
  tab: TabName;
  unread: boolean;
  bottom: number;
  onChange: (tab: TabName) => void;
}) {
  return (
    <View
      style={{
        position: 'absolute',
        left: 44,
        right: 44,
        bottom,
        height: 64,
        borderRadius: 32,
        backgroundColor: colors.card,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 10,
        zIndex: 40,
        ...shadow.dock,
      }}
    >
      {ITEMS.map((item) => {
        const on = item.tab === tab;
        const label = item.tab === 'Alerts' && unread ? 'Alerts, new alerts' : item.label;
        return (
          <Pressable
            key={item.tab}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(item.tab)}
            style={({ pressed }) => [{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? colors.red : 'transparent',
            }, pressed && { opacity: 0.72 }]}
          >
            <Icon name={item.icon} color={on ? '#fff' : colors.navInactive} />
            {item.tab === 'Alerts' && unread ? (
              <View
                accessibilityElementsHidden
                style={{
                  position: 'absolute',
                  top: 9,
                  right: 10,
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: colors.red,
                  borderWidth: 1.5,
                  borderColor: '#fff',
                }}
              />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
