/**
 * One trip. The route is a straight line from start to end until a history
 * polyline exists.
 */
import React from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';

import type { RootStackParamList } from '../../App';
import { getStops, getTrips, listTrucks } from '../lib/api';
import { dayLabel, formatClock, formatDuration, formatKm, formatSpeed } from '../lib/format';
import { lookback, tripNotes } from '../lib/timeline';
import { colors, font, shadow } from '../theme';
import { Icon } from '../components/Icon';
import { LiveMap } from '../components/LiveMap';
import { PlaceSpan } from '../hooks/usePlace';
import { EmptyNote, PrimaryButton, RoundButton, SheetHandle } from '../components/Chrome';
import { useUiStore } from '../store/ui';

type Props = NativeStackScreenProps<RootStackParamList, 'TripDetail'>;

const PAD = { top: 72, right: 36, bottom: 56, left: 36 };

export function TripDetailScreen({ route, navigation }: Props) {
  const { truckId, tripId } = route.params;
  const insets = useSafeAreaInsets();
  const openTab = useUiStore((s) => s.openTab);
  const window = React.useMemo(() => lookback(7), []);

  const trucks = useQuery({ queryKey: ['trucks'], queryFn: listTrucks });
  const plate = trucks.data?.find((truck) => truck.device.id === truckId)?.device.plate ?? '';
  const trips = useQuery({
    queryKey: ['truck', truckId, 'trips', '7d'],
    queryFn: () => getTrips(truckId, window.from, window.to, 100),
  });
  const stops = useQuery({
    queryKey: ['truck', truckId, 'stops', '7d'],
    queryFn: () => getStops(truckId, window.from, window.to, 100),
  });
  const trip = (trips.data ?? []).find((item) => item.id === tripId);
  const notes = trip ? tripNotes(trip, stops.data ?? []) : null;
  const loading = trips.isLoading;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }}>
      <View style={{ height: 380 }}>
        {trip ? (
          <LiveMap
            route={{
              from: { lat: trip.startLat, lng: trip.startLng },
              to: { lat: trip.endLat, lng: trip.endLng },
            }}
            endPin
            fitPadding={PAD}
            interactive={false}
          />
        ) : (
          <View style={{ flex: 1, backgroundColor: colors.mapBase }} />
        )}
      </View>
      <View style={{ position: 'absolute', top: insets.top + 9, left: 16, zIndex: 20 }}>
        <RoundButton label="Back" onPress={() => navigation.goBack()}>
          <Icon name="chevronLeft" />
        </RoundButton>
      </View>

      <View style={{
        flex: 1,
        marginTop: -30,
        backgroundColor: colors.card,
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        paddingTop: 10,
        ...shadow.sheet,
      }}
      >
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 + insets.bottom }}
        >
          <SheetHandle marginBottom={18} />
          {loading ? (
            <ActivityIndicator color={colors.mute} style={{ marginTop: 32 }} />
          ) : !trip ? (
            <EmptyNote title="Trip not found" body="It may be older than the last 7 days." />
          ) : (
            <>
              <Text maxFontSizeMultiplier={1.2} style={label}>
                {`${plate || 'Truck'} · ${dayLabel(trip.start)}`}
              </Text>
              <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 24, letterSpacing: -0.5, color: colors.ink, marginTop: 4 }}>
                <PlaceSpan lat={trip.startLat} lng={trip.startLng} variant="short" style={title} />
                {' → '}
                <PlaceSpan lat={trip.endLat} lng={trip.endLng} variant="short" style={title} />
              </Text>
              <View style={grid}>
                <Cell label="Distance" value={formatKm(trip.distanceM)} unit="km" edge />
                <Cell label="Duration" value={formatDuration(trip.durationSec)} />
                <Cell label="Average" value={formatSpeed(trip.avgSpeed)} unit="km/h" top edge />
                <Cell label="Top speed" value={formatSpeed(trip.maxSpeed)} unit="km/h" top />
              </View>
              <View style={{ marginTop: 22, gap: 18 }}>
                <Point
                  time={formatClock(trip.start)}
                  hollow
                  lat={trip.startLat}
                  lng={trip.startLng}
                  note={notes?.start ?? ''}
                />
                <Point
                  time={formatClock(trip.end)}
                  hollow={false}
                  lat={trip.endLat}
                  lng={trip.endLng}
                  note={notes?.end ?? ''}
                />
              </View>
              <View style={{ marginTop: 26 }}>
                <PrimaryButton
                  label="Show truck live"
                  onPress={() => {
                    openTab('Map', truckId);
                    navigation.navigate('Main');
                  }}
                />
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

function Cell({ label: name, value, unit, top, edge }: { label: string; value: string; unit?: string; top?: boolean; edge?: boolean }) {
  return (
    <View style={{
      width: '50%',
      paddingVertical: 14,
      paddingRight: 18,
      paddingLeft: edge ? 24 : 18,
      borderTopWidth: top ? 1 : 0,
      borderRightWidth: edge ? 1 : 0,
      borderColor: colors.line,
    }}
    >
      <Text maxFontSizeMultiplier={1.2} style={label}>{name}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 20, letterSpacing: -0.3, color: colors.ink, marginTop: 3 }}>
        {value}
        {unit ? <Text style={{ fontFamily: font.medium, fontSize: 13, letterSpacing: 0, color: colors.mute }}>{` ${unit}`}</Text> : null}
      </Text>
    </View>
  );
}

function Point({ time, hollow, lat, lng, note }: { time: string; hollow: boolean; lat: number; lng: number; note: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 14 }}>
      <Text maxFontSizeMultiplier={1.2} style={{ width: 58, fontFamily: font.regular, fontSize: 13, color: colors.mute }}>{time}</Text>
      <View style={{
        width: 10,
        height: 10,
        borderRadius: 5,
        marginTop: 5,
        backgroundColor: hollow ? '#fff' : colors.red,
        borderWidth: hollow ? 2 : 0,
        borderColor: colors.red,
      }}
      />
      <View style={{ flex: 1 }}>
        <PlaceSpan lat={lat} lng={lng} variant="line" style={{ fontFamily: font.semibold, fontSize: 15, color: colors.ink }} />
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, marginTop: 2 }}>{note}</Text>
      </View>
    </View>
  );
}

const label = { fontFamily: font.medium, fontSize: 12, color: colors.mute };
const title = { fontFamily: font.bold, fontSize: 24, letterSpacing: -0.5, color: colors.ink };
const grid = {
  flexDirection: 'row' as const,
  flexWrap: 'wrap' as const,
  marginTop: 18,
  marginHorizontal: -24,
  borderTopWidth: 1,
  borderBottomWidth: 1,
  borderColor: colors.line,
};
