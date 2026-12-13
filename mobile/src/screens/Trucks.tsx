/**
 * Truck list. Status comes from statusFromPosition. Make is Device.label.
 */
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { getAuth, signOut } from '@react-native-firebase/auth';

import type { RootStackParamList } from '../../App';
import { listTrucks } from '../lib/api';
import { fleetCounts, truckSubtitle } from '../lib/fleet';
import { formatRelativeTime, statusFromPosition, type TruckSummary } from '../lib/types';
import { useAuthStore } from '../store/auth';
import { colors, dotColor, font, minTouchTarget, shadow, type Status } from '../theme';
import { haptics } from '../lib/haptics';
import { TruckArt } from '../components/TruckArt';
import { StatusLabel } from '../components/StatusLabel';
import { EmptyNote, TextTabs } from '../components/Chrome';

type Filter = 'all' | Exclude<Status, 'Offline'>;

export function TrucksScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const clearSession = useAuthStore((s) => s.clear);
  const [filter, setFilter] = useState<Filter>('all');
  const trucksQuery = useQuery({ queryKey: ['trucks'], queryFn: listTrucks });
  const trucks = trucksQuery.data ?? [];
  const counts = useMemo(() => fleetCounts(trucks), [trucks]);
  const visible = useMemo(() => {
    if (filter === 'all') return trucks;
    return trucks.filter((truck) => statusFromPosition(truck.latest) === filter);
  }, [trucks, filter]);

  function signOutPress() {
    haptics.tap();
    Alert.alert('Sign out?', 'You\'ll need to verify your phone again to come back.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          try { await signOut(getAuth()); } catch { /* already signed out */ }
          clearSession();
        },
      },
    ]);
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 17,
        paddingHorizontal: 20,
        paddingBottom: 120 + insets.bottom,
        flexGrow: 1,
      }}
      refreshControl={
        <RefreshControl
          refreshing={trucksQuery.isFetching && !trucksQuery.isLoading}
          tintColor={colors.ink}
          onRefresh={() => {
            haptics.tap();
            trucksQuery.refetch();
          }}
        />
      }
    >
      <Text maxFontSizeMultiplier={1.3} style={pageTitle}>Trucks</Text>

      {trucksQuery.isLoading ? (
        <ActivityIndicator color={colors.mute} style={{ marginTop: 48 }} />
      ) : trucksQuery.isError ? (
        <EmptyNote title="Could not load trucks" body="Pull down to try again." />
      ) : trucks.length === 0 ? (
        <EmptyNote title="No trucks yet" body="Once a tracker connects, it shows up here." />
      ) : (
        <>
          <View style={[card, { marginTop: 20, paddingTop: 18, paddingHorizontal: 20, paddingBottom: 16, overflow: 'hidden' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text maxFontSizeMultiplier={1.2} style={label}>Fleet right now</Text>
                <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 22, letterSpacing: -0.4, color: colors.ink, marginTop: 4 }}>
                  {`${counts.running} of ${counts.total} moving`}
                </Text>
              </View>
              <TruckArt width={132} prefix="fleet" />
            </View>
            <View style={{ flexDirection: 'row', height: 4, gap: 3, marginTop: 16 }}>
              <Bar n={counts.running} color={colors.statusRunning} />
              <Bar n={counts.idle} color={colors.statusIdle} />
              <Bar n={counts.stopped} color={colors.statusStopped} />
              <Bar n={counts.offline} color={colors.statusOffline} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
              <Legend n={counts.running} status="Running" word="running" />
              <Legend n={counts.idle} status="Idle" word="idle" />
              <Legend n={counts.stopped} status="Stopped" word="stopped" />
              <Legend n={counts.offline} status="Offline" word="offline" />
            </View>
          </View>

          <TextTabs
            style={{ marginTop: 24 }}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'Running', label: 'Running' },
              { value: 'Idle', label: 'Idle' },
              { value: 'Stopped', label: 'Stopped' },
            ]}
          />

          {visible.length === 0 ? (
            <EmptyNote title="Nothing in this filter" body="Try All to see the rest of the fleet." />
          ) : (
            <View style={[card, { marginTop: 12 }]}>
              {visible.map((truck, index) => (
                <TruckRow
                  key={truck.device.id}
                  truck={truck}
                  first={index === 0}
                  onPress={() => navigation.navigate('TruckDetail', { truckId: truck.device.id })}
                />
              ))}
            </View>
          )}
        </>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        onPress={signOutPress}
        style={({ pressed }) => [{ minHeight: minTouchTarget, alignItems: 'center', justifyContent: 'center', marginTop: 28 }, pressed && { opacity: 0.72 }]}
      >
        <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 15, color: colors.mute }}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function TruckRow({ truck, first, onPress }: { truck: TruckSummary; first: boolean; onPress: () => void }) {
  const status = statusFromPosition(truck.latest);
  const subtitle = truckSubtitle(truck.device.label, status, truck.latest?.speed ?? 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${truck.device.plate}, ${status}`}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 14,
        paddingHorizontal: 18,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: colors.line,
      }, pressed && { opacity: 0.72 }]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.semibold, fontSize: 16, color: colors.ink }}>{truck.device.plate}</Text>
        {subtitle ? (
          <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, marginTop: 2 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <StatusLabel status={status} />
        <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.regular, fontSize: 12, color: colors.mute, marginTop: 3 }}>
          {formatRelativeTime(truck.latest?.at)}
        </Text>
      </View>
    </Pressable>
  );
}

function Bar({ n, color }: { n: number; color: string }) {
  if (n <= 0) return null;
  return <View style={{ flex: n, borderRadius: 2, backgroundColor: color }} />;
}

function Legend({ n, status, word }: { n: number; status: Status; word: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityLabel={`${n} ${word}`}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor(status) }} />
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 12, color: colors.mute }}>
        {`${n} ${word}`}
      </Text>
    </View>
  );
}

const pageTitle = { fontFamily: font.bold, fontSize: 28, letterSpacing: -0.6, color: colors.ink };
const label = { fontFamily: font.medium, fontSize: 12, color: colors.mute };
const card = { backgroundColor: colors.card, borderRadius: 22, ...shadow.card };
