/**
 * Truck detail. Latest position from the truck query (kept fresh by the
 * live socket) and the latest trip in the last 7 days.
 */
import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { RootStackParamList } from '../../App';
import { getTrips, getTruck } from '../lib/api';
import { formatKm, formatSpeed, headingLong } from '../lib/format';
import { latestTrip, lookback } from '../lib/timeline';
import { formatRelativeTime, statusFromPosition, type TruckSummary } from '../lib/types';
import { useUiStore } from '../store/ui';
import { colors, font, shadow } from '../theme';
import { haptics } from '../lib/haptics';
import { Icon } from '../components/Icon';
import { TruckArt } from '../components/TruckArt';
import { LiveMap } from '../components/LiveMap';
import { PlaceSpan } from '../hooks/usePlace';
import { StatusLabel } from '../components/StatusLabel';
import { GhostButton, PrimaryButton, RoundButton } from '../components/Chrome';
import { EmptyNote } from '../components/Chrome';

type Props = NativeStackScreenProps<RootStackParamList, 'TruckDetail'>;

const MINI_PAD = { top: 16, right: 16, bottom: 16, left: 16 };

export function TruckDetailScreen({ route, navigation }: Props) {
  const { truckId } = route.params;
  const insets = useSafeAreaInsets();
  const openTab = useUiStore((s) => s.openTab);
  const queryClient = useQueryClient();
  const window = useMemo(() => lookback(7), []);

  const truckQuery = useQuery({
    queryKey: ['truck', truckId],
    queryFn: () => getTruck(truckId),
    placeholderData: () => queryClient.getQueryData<TruckSummary[]>(['trucks'])?.find((t) => t.device.id === truckId),
  });
  const tripsQuery = useQuery({
    queryKey: ['truck', truckId, 'trips', '7d'],
    queryFn: () => getTrips(truckId, window.from, window.to, 100),
  });
  const truck = truckQuery.data;
  const trip = latestTrip(tripsQuery.data);
  const status = statusFromPosition(truck?.latest);
  const make = truck?.device.label?.trim();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{
        paddingTop: insets.top + 7,
        paddingHorizontal: 16,
        paddingBottom: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
      >
        <RoundButton label="Back" onPress={() => navigation.goBack()}>
          <Icon name="chevronLeft" />
        </RoundButton>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 18, letterSpacing: -0.3, color: colors.ink }}>
            {truck?.device.plate ?? 'Truck'}
          </Text>
          {make ? (
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute }}>{make}</Text>
          ) : null}
        </View>
        {truck ? <StatusLabel status={status} /> : null}
      </View>

      {truckQuery.isLoading && !truck ? (
        <ActivityIndicator color={colors.mute} style={{ marginTop: 48 }} />
      ) : truckQuery.isError || !truck ? (
        <EmptyNote title="Could not load this truck" body="Go back and pull to refresh." />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 + insets.bottom }}>
          <View style={[card, { height: 206, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 14, overflow: 'hidden' }]}>
            <Text maxFontSizeMultiplier={1.2} style={label}>Current speed</Text>
            <Text maxFontSizeMultiplier={1.15} style={{ fontFamily: font.bold, fontSize: 40, letterSpacing: -1.3, color: colors.ink, marginTop: 2 }}>
              {formatSpeed(truck.latest?.speed)}
              <Text style={{ fontFamily: font.medium, fontSize: 16, letterSpacing: 0, color: colors.mute }}>{' km/h'}</Text>
            </Text>
            <View style={{ position: 'absolute', right: 14, bottom: 10 }} pointerEvents="none">
              <TruckArt width={270} prefix={`hero-${truck.device.id}`} />
            </View>
          </View>

          <View style={[card, { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap' }]}>
            <GridCell label="Ignition" value={ignitionLabel(truck.latest?.ignition)} edge />
            <GridCell label="Heading" value={headingLong(truck.latest?.heading)} />
            <GridCell label="Updated" value={formatRelativeTime(truck.latest?.at)} edge top />
            <GridCell label="Near" top>
              {truck.latest ? (
                <PlaceSpan
                  lat={truck.latest.lat}
                  lng={truck.latest.lng}
                  variant="line"
                  style={valueStyle}
                />
              ) : (
                <Text style={valueStyle}>—</Text>
              )}
            </GridCell>
          </View>

          <View style={{ marginTop: 12, borderRadius: 22, ...shadow.card }}>
            <View style={{ height: 120, borderRadius: 22, overflow: 'hidden' }}>
              {truck.latest ? (
                <LiveMap
                  interactive={false}
                  labels={false}
                  pinSize={36}
                  halo={10}
                  fitPadding={MINI_PAD}
                  trucks={[{
                    id: truck.device.id,
                    lat: truck.latest.lat,
                    lng: truck.latest.lng,
                    status,
                    plate: truck.device.plate,
                    selected: true,
                  }]}
                  route={trip ? {
                    from: { lat: trip.startLat, lng: trip.startLng },
                    to: { lat: truck.latest.lat, lng: truck.latest.lng },
                  } : null}
                />
              ) : (
                <View style={{ flex: 1, backgroundColor: colors.mapBase }} />
              )}
            </View>
          </View>

          {trip ? (
            <PressableCard
              onPress={() => navigation.navigate('TripDetail', { truckId, tripId: trip.id })}
            >
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.2} style={label}>Latest trip</Text>
                <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.semibold, fontSize: 15, color: colors.ink, marginTop: 2 }}>
                  <PlaceSpan lat={trip.startLat} lng={trip.startLng} variant="short" style={tripTitle} />
                  {' → '}
                  <PlaceSpan lat={trip.endLat} lng={trip.endLng} variant="short" style={tripTitle} />
                  {` · ${formatKm(trip.distanceM)} km`}
                </Text>
              </View>
              <Icon name="chevronRight" size={18} color={colors.mute} />
            </PressableCard>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <PrimaryButton flex={1.4} label="Trips" onPress={() => { openTab('Trips', truckId); navigation.navigate('Main'); }} />
            <GhostButton flex={1} label="Alerts" onPress={() => { openTab('Alerts'); navigation.navigate('Main'); }} />
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function ignitionLabel(ignition: boolean | undefined): string {
  if (ignition == null) return '—';
  return ignition ? 'On' : 'Off';
}

function GridCell({
  label: name,
  value,
  children,
  edge,
  top,
}: {
  label: string;
  value?: string;
  children?: React.ReactNode;
  edge?: boolean;
  top?: boolean;
}) {
  return (
    <View style={{
      width: '50%',
      paddingVertical: 14,
      paddingHorizontal: 18,
      borderRightWidth: edge ? 1 : 0,
      borderTopWidth: top ? 1 : 0,
      borderColor: colors.line,
    }}
    >
      <Text maxFontSizeMultiplier={1.2} style={label}>{name}</Text>
      {children ?? (
        <Text maxFontSizeMultiplier={1.3} numberOfLines={2} style={valueStyle}>{value}</Text>
      )}
    </View>
  );
}

function PressableCard({ children, onPress }: { children: React.ReactNode; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Latest trip"
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [card, {
        marginTop: 12,
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        paddingHorizontal: 18,
        gap: 12,
      }, pressed && { opacity: 0.72 }]}
    >
      {children}
    </Pressable>
  );
}

const label = { fontFamily: font.medium, fontSize: 12, color: colors.mute };
const valueStyle = { fontFamily: font.semibold, fontSize: 17, color: colors.ink, marginTop: 3 };
const tripTitle = { fontFamily: font.semibold, fontSize: 15, color: colors.ink };
const card = { backgroundColor: colors.card, borderRadius: 22, ...shadow.card };
