/**
 * Trips and stops for one truck, merged newest-first.
 * Date tabs filter on start, client-side. The fetch covers the last 7 days.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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

import type { RootStackParamList } from '../../App';
import { getStops, getTrips, listTrucks } from '../lib/api';
import {
  distanceHeadline,
  formatDuration,
  formatKm,
  formatTimeRange,
  formatClock,
  plural,
  type TripRange,
} from '../lib/format';
import { filterByStart, lookback, mergeTimeline, rangeSummary } from '../lib/timeline';
import { statusFromPosition } from '../lib/types';
import { useUiStore } from '../store/ui';
import { colors, font, shadow } from '../theme';
import { haptics } from '../lib/haptics';
import { Icon } from '../components/Icon';
import { PlaceSpan } from '../hooks/usePlace';
import { EmptyNote, TextTabs } from '../components/Chrome';
import { StatusLabel } from '../components/StatusLabel';

const RANGES: { value: TripRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'Last 7 days' },
];

export function TripsScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const tripsTruckId = useUiStore((s) => s.tripsTruckId);
  const setTripsTruck = useUiStore((s) => s.setTripsTruck);
  const selectedTruckId = useUiStore((s) => s.selectedTruckId);
  const [range, setRange] = useState<TripRange>('today');
  const [picker, setPicker] = useState(false);

  const trucksQuery = useQuery({ queryKey: ['trucks'], queryFn: listTrucks });
  const trucks = trucksQuery.data ?? [];

  useEffect(() => {
    if (tripsTruckId && trucks.some((truck) => truck.device.id === tripsTruckId)) return;
    const fallback = trucks.find((truck) => truck.device.id === selectedTruckId) ?? trucks[0];
    if (fallback) setTripsTruck(fallback.device.id);
  }, [trucks, tripsTruckId, selectedTruckId, setTripsTruck]);

  const truck = trucks.find((item) => item.device.id === tripsTruckId);
  const window = useMemo(() => lookback(7), []);
  const tripsQuery = useQuery({
    queryKey: ['truck', truck?.device.id, 'trips', '7d'],
    queryFn: () => getTrips(truck!.device.id, window.from, window.to, 100),
    enabled: !!truck,
  });
  const stopsQuery = useQuery({
    queryKey: ['truck', truck?.device.id, 'stops', '7d'],
    queryFn: () => getStops(truck!.device.id, window.from, window.to, 100),
    enabled: !!truck,
  });

  const trips = useMemo(
    () => filterByStart(tripsQuery.data ?? [], range),
    [tripsQuery.data, range],
  );
  const stops = useMemo(
    () => filterByStart(stopsQuery.data ?? [], range),
    [stopsQuery.data, range],
  );
  const items = useMemo(() => mergeTimeline(trips, stops), [trips, stops]);
  const summary = rangeSummary(trips, stops);
  const loading = trucksQuery.isLoading || (!!truck && (tripsQuery.isLoading || stopsQuery.isLoading));
  const failed = trucksQuery.isError || tripsQuery.isError || stopsQuery.isError;
  const refreshing = (tripsQuery.isFetching || stopsQuery.isFetching || trucksQuery.isFetching) && !loading;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 17,
          paddingHorizontal: 20,
          paddingBottom: 120 + insets.bottom,
          flexGrow: 1,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.ink}
            onRefresh={() => {
              haptics.tap();
              trucksQuery.refetch();
              tripsQuery.refetch();
              stopsQuery.refetch();
            }}
          />
        }
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text maxFontSizeMultiplier={1.3} style={pageTitle}>Trips</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={truck ? `Truck ${truck.device.plate}` : 'Choose a truck'}
            onPress={() => {
              haptics.tap();
              setPicker(true);
            }}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }, pressed && { opacity: 0.72 }]}
          >
            <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 14, color: colors.ink2 }}>
              {truck?.device.plate ?? 'Choose'}
            </Text>
            <Icon name="chevronDown" size={18} color={colors.ink2} />
          </Pressable>
        </View>

        <TextTabs options={RANGES} value={range} onChange={setRange} style={{ marginTop: 20 }} />

        <View style={{ marginTop: 28 }}>
          <Text maxFontSizeMultiplier={1.2} style={label}>{distanceHeadline(range)}</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.bold, fontSize: 44, letterSpacing: -1.5, color: colors.ink, marginTop: 2 }}>
            {formatKm(summary.distanceM)}
            <Text style={{ fontFamily: font.medium, fontSize: 18, letterSpacing: 0, color: colors.mute }}>{' km'}</Text>
          </Text>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 14, color: colors.mute, marginTop: 4 }}>
            {`${plural(summary.trips, 'trip')} · ${formatDuration(summary.drivingSec)} driving · ${plural(summary.stops, 'stop')}`}
          </Text>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.mute} style={{ marginTop: 48 }} />
        ) : failed ? (
          <EmptyNote title="Could not load trips" body="Pull down to try again." />
        ) : !truck ? (
          <EmptyNote title="No trucks yet" body="Once a tracker connects, its trips show up here." />
        ) : items.length === 0 ? (
          <EmptyNote title="No trips" body="Trips and stops for this range show up here." />
        ) : (
          <View style={[card, { marginTop: 28, paddingVertical: 4 }]}>
            <View style={{ position: 'absolute', left: 23, top: 30, bottom: 30, width: 2, backgroundColor: colors.line }} />
            {items.map((item) => (
              item.kind === 'trip' ? (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Trip, ${formatKm(item.trip.distanceM)} kilometres`}
                  onPress={() => {
                    haptics.tap();
                    navigation.navigate('TripDetail', { truckId: truck.device.id, tripId: item.trip.id });
                  }}
                  style={({ pressed }) => [row, pressed && { opacity: 0.72 }]}
                >
                  <Dot kind="trip" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text maxFontSizeMultiplier={1.3} style={rowTitle}>
                      <PlaceSpan lat={item.trip.startLat} lng={item.trip.startLng} variant="short" style={rowTitle} />
                      {' → '}
                      <PlaceSpan lat={item.trip.endLat} lng={item.trip.endLng} variant="short" style={rowTitle} />
                    </Text>
                    <Text maxFontSizeMultiplier={1.3} style={rowSub}>{formatTimeRange(item.trip.start, item.trip.end)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text maxFontSizeMultiplier={1.2} style={rowTitle}>{formatKm(item.trip.distanceM)} km</Text>
                    <Text maxFontSizeMultiplier={1.2} style={rowSub}>{formatDuration(item.trip.durationSec)}</Text>
                  </View>
                </Pressable>
              ) : (
                <View key={item.id} style={row}>
                  <Dot kind="stop" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <PlaceSpan lat={item.stop.lat} lng={item.stop.lng} variant="line" style={rowTitle} />
                    <Text maxFontSizeMultiplier={1.3} style={rowSub}>
                      {item.stop.open
                        ? `Stopped since ${formatClock(item.stop.start)}`
                        : formatTimeRange(item.stop.start, item.stop.end)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text maxFontSizeMultiplier={1.2} style={rowTitle}>{formatDuration(item.stop.durationSec)}</Text>
                    {item.stop.open ? (
                      <Text maxFontSizeMultiplier={1.2} style={[rowSub, { color: colors.red }]}>Now</Text>
                    ) : (
                      <Text maxFontSizeMultiplier={1.2} style={rowSub}>Stop</Text>
                    )}
                  </View>
                </View>
              )
            ))}
          </View>
        )}
      </ScrollView>

      <Modal visible={picker} transparent animationType="fade" onRequestClose={() => setPicker(false)}>
        <Pressable style={scrim} onPress={() => setPicker(false)}>
          <Pressable style={[card, { marginHorizontal: 20, paddingVertical: 8 }]} onPress={() => {}}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 18, color: colors.ink, paddingHorizontal: 18, paddingVertical: 12 }}>
              Choose a truck
            </Text>
            {trucks.map((item) => (
              <Pressable
                key={item.device.id}
                accessibilityRole="button"
                accessibilityLabel={item.device.plate}
                onPress={() => {
                  haptics.tap();
                  setTripsTruck(item.device.id);
                  setPicker(false);
                }}
                style={({ pressed }) => [{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 18,
                  paddingVertical: 14,
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                  minHeight: 44,
                }, pressed && { opacity: 0.72 }]}
              >
                <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 16, color: colors.ink }}>{item.device.plate}</Text>
                <StatusLabel status={statusFromPosition(item.latest)} />
              </Pressable>
            ))}
            {trucks.length === 0 ? (
              <Text style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, padding: 18 }}>No trucks yet</Text>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Dot({ kind }: { kind: 'trip' | 'stop' }) {
  return (
    <View style={{ width: 12, alignItems: 'center', paddingTop: 5 }}>
      <View style={kind === 'trip' ? {
        width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red,
      } : {
        width: 10, height: 10, borderRadius: 5, backgroundColor: '#fff', borderWidth: 2, borderColor: colors.statusStopped,
      }}
      />
    </View>
  );
}

const pageTitle = { fontFamily: font.bold, fontSize: 28, letterSpacing: -0.6, color: colors.ink };
const label = { fontFamily: font.medium, fontSize: 12, color: colors.mute };
const rowTitle = { fontFamily: font.semibold, fontSize: 15, color: colors.ink };
const rowSub = { fontFamily: font.regular, fontSize: 13, color: colors.mute, marginTop: 2 };
const row = { flexDirection: 'row' as const, gap: 14, paddingVertical: 14, paddingHorizontal: 18 };
const card = { backgroundColor: colors.card, borderRadius: 22, ...shadow.card };
const scrim = { flex: 1, backgroundColor: 'rgba(21,19,26,0.28)', justifyContent: 'center' as const };
