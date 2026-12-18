import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';

import { listAlerts } from '../lib/api';
import { haptics } from '../lib/haptics';
import { useUiStore } from '../store/ui';
import { colors } from '../theme';
import { Dock } from '../components/Dock';
import { FleetMapScreen } from './FleetMap';
import { TripsScreen } from './Trips';
import { TrucksScreen } from './Trucks';
import { GeofencesScreen } from './Geofences';
import { AlertsScreen } from './Alerts';

export function MainScreen() {
  const insets = useSafeAreaInsets();
  const tab = useUiStore((s) => s.tab);
  const setTab = useUiStore((s) => s.setTab);
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => listAlerts() });
  const unread = (alerts.data ?? []).some((row) => !row.acknowledged);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {tab === 'Map' && <FleetMapScreen />}
      {tab === 'Trips' && <TripsScreen />}
      {tab === 'Trucks' && <TrucksScreen />}
      {tab === 'Fences' && <GeofencesScreen />}
      {tab === 'Alerts' && <AlertsScreen />}
      <Dock
        tab={tab}
        unread={unread}
        bottom={24 + insets.bottom}
        onChange={(next) => {
          haptics.tap();
          setTab(next);
        }}
      />
    </View>
  );
}
