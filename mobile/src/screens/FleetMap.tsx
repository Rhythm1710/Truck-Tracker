/**
 * Map and live tracking. Trucks come from GET /v1/trucks; positions update
 * over the shared live socket, which writes the same query cache.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';

import type { RootStackParamList } from '../../App';
import { getTrips, listTrucks } from '../lib/api';
import { useLive } from '../lib/LiveProvider';
import { fleetCounts, truckById } from '../lib/fleet';
import { formatSpeed, headingShort } from '../lib/format';
import { lookback, latestTrip } from '../lib/timeline';
import { formatRelativeTime, statusFromPosition, type TruckSummary } from '../lib/types';
import { useUiStore } from '../store/ui';
import { colors, font } from '../theme';
import { haptics } from '../lib/haptics';
import { Icon } from '../components/Icon';
import { LiveMap, type LiveMapHandle } from '../components/LiveMap';
import { PlaceSpan } from '../hooks/usePlace';
import { StatusLabel } from '../components/StatusLabel';
import {
  EmptyNote,
  GhostButton,
  PrimaryButton,
  RoundButton,
  Segmented,
  SheetHandle,
} from '../components/Chrome';
type Filter = 'all' | 'Running' | 'Idle' | 'Stopped';

const PAD = { top: 176, right: 40, bottom: 300, left: 40 };

export function FleetMapScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const mapRef = useRef<LiveMapHandle>(null);
  const { status: live } = useLive();
  const selectedId = useUiStore((s) => s.selectedTruckId);
  const selectTruck = useUiStore((s) => s.selectTruck);
  const openTab = useUiStore((s) => s.openTab);
  const [filter, setFilter] = useState<Filter>('all');
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const trucksQuery = useQuery({ queryKey: ['trucks'], queryFn: listTrucks });
  const trucks = trucksQuery.data ?? [];
  const counts = useMemo(() => fleetCounts(trucks), [trucks]);

  const visible = useMemo(() => {
    if (filter === 'all') return trucks;
    return trucks.filter((truck) => statusFromPosition(truck.latest) === filter);
  }, [trucks, filter]);

  useEffect(() => {
    if (!visible.length) return;
    if (selectedId && visible.some((truck) => truck.device.id === selectedId)) return;
    const running = visible.find((truck) => statusFromPosition(truck.latest) === 'Running');
    selectTruck((running ?? visible[0]).device.id);
  }, [visible, selectedId, selectTruck]);

  const selected = truckById(visible, selectedId) ?? truckById(trucks, selectedId);
  const window = useMemo(() => lookback(7), [trucksQuery.dataUpdatedAt]);
  const tripsQuery = useQuery({
    queryKey: ['truck', selected?.device.id, 'trips', '7d'],
    queryFn: () => getTrips(selected!.device.id, window.from, window.to, 100),
    enabled: !!selected,
  });
  const trip = latestTrip(tripsQuery.data);
  const route = useMemo(() => {
    if (!trip || !selected?.latest) return null;
    const to = trip.open
      ? { lat: selected.latest.lat, lng: selected.latest.lng }
      : { lat: trip.endLat, lng: trip.endLng };
    return { from: { lat: trip.startLat, lng: trip.startLng }, to };
  }, [trip, selected]);

  const markers = visible
    .filter((truck) => truck.latest)
    .map((truck) => ({
      id: truck.device.id,
      lat: truck.latest!.lat,
      lng: truck.latest!.lng,
      status: statusFromPosition(truck.latest),
      plate: truck.device.plate,
      selected: truck.device.id === selected?.device.id,
    }));

  const conn = connectionLabel(live);

  return (
    <View style={{ flex: 1, backgroundColor: colors.mapBase }}>
      <LiveMap
        ref={mapRef}
        trucks={markers}
        route={route}
        fitPadding={PAD}
        onSelectTruck={(id) => {
          haptics.tap();
          selectTruck(id);
        }}
      />

      <View style={{
        position: 'absolute',
        top: insets.top + 9,
        left: 16,
        right: 16,
        flexDirection: 'row',
        gap: 10,
        zIndex: 20,
      }}
      >
        <View style={{
          flex: 1,
          height: 48,
          borderRadius: 24,
          backgroundColor: colors.card,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          shadowColor: '#15131A',
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.05,
          shadowRadius: 24,
          elevation: 4,
        }}
        >
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 16, color: colors.ink }}>
            My fleet
          </Text>
          <View
            accessibilityRole="text"
            accessibilityLabel={conn.text}
            accessibilityLiveRegion="polite"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: conn.dot }} />
            <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 13, color: colors.ink2 }}>
              {conn.text}
            </Text>
          </View>
        </View>
        <RoundButton
          size={48}
          label="Recenter map"
          onPress={() => mapRef.current?.recenter()}
        >
          <Icon name="crosshair" />
        </RoundButton>
      </View>

      <View style={{ position: 'absolute', top: insets.top + 69, left: 16, zIndex: 20 }}>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: counts.total },
            { value: 'Running', label: 'Running', count: counts.running },
            { value: 'Idle', label: 'Idle', count: counts.idle },
            { value: 'Stopped', label: 'Stopped', count: counts.stopped },
          ]}
        />
      </View>

      <View style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: 104 + insets.bottom,
        backgroundColor: colors.card,
        borderRadius: 28,
        paddingTop: 10,
        paddingHorizontal: 20,
        paddingBottom: 18,
        zIndex: 30,
        shadowColor: '#15131A',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.05,
        shadowRadius: 24,
        elevation: 6,
      }}
      >
        <SheetHandle />
        {trucksQuery.isLoading ? (
          <ActivityIndicator color={colors.mute} style={{ marginVertical: 28 }} />
        ) : trucksQuery.isError ? (
          <EmptyNote title="Could not load trucks" body="Check the connection and try again." />
        ) : !selected ? (
          <EmptyNote
            title={trucks.length ? 'Nothing in this filter' : 'No trucks yet'}
            body={trucks.length ? 'Try All to see the rest of the fleet.' : 'Once a tracker connects, it shows up here.'}
          />
        ) : (
          <SheetBody
            truck={selected}
            onTrips={() => openTab('Trips', selected.device.id)}
            onDetails={() => navigation.navigate('TruckDetail', { truckId: selected.device.id })}
          />
        )}
        {trucksQuery.isError ? (
          <View style={{ marginTop: 8 }}>
            <GhostButton label="Try again" onPress={() => { trucksQuery.refetch(); }} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function SheetBody({
  truck,
  onTrips,
  onDetails,
}: {
  truck: TruckSummary;
  onTrips: () => void;
  onDetails: () => void;
}) {
  const status = statusFromPosition(truck.latest);
  const make = truck.device.label?.trim();
  return (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 20, letterSpacing: -0.3, color: colors.ink }}>
            {truck.device.plate}
          </Text>
          <Text maxFontSizeMultiplier={1.3} style={[subStyle, { marginTop: 2 }]}>
            {make ? `${make} · ` : ''}
            {truck.latest ? (
              <PlaceSpan lat={truck.latest.lat} lng={truck.latest.lng} variant="line" style={subStyle} />
            ) : 'No position yet'}
          </Text>
        </View>
        <StatusLabel status={status} />
      </View>
      <View style={{
        flexDirection: 'row',
        marginTop: 16,
        marginBottom: 18,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
      >
        <Stat label="Speed" value={formatSpeed(truck.latest?.speed)} unit="km/h" />
        <Stat label="Heading" value={headingShort(truck.latest?.heading)} border />
        <Stat label="Updated" value={formatRelativeTime(truck.latest?.at)} border />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <PrimaryButton flex={1.4} label="View trips" onPress={onTrips} />
        <GhostButton flex={1} label="Details" onPress={onDetails} />
      </View>
    </>
  );
}

function Stat({ label, value, unit, border }: { label: string; value: string; unit?: string; border?: boolean }) {
  return (
    <View style={{ flex: 1, paddingVertical: 12, paddingLeft: border ? 14 : 0, borderLeftWidth: border ? 1 : 0, borderColor: colors.line }}>
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 12, color: colors.mute }}>{label}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 18, letterSpacing: -0.3, color: colors.ink, marginTop: 3 }}>
        {value}
        {unit ? <Text style={{ fontFamily: font.medium, fontSize: 13, letterSpacing: 0, color: colors.mute }}>{` ${unit}`}</Text> : null}
      </Text>
    </View>
  );
}

function connectionLabel(status: ReturnType<typeof useLive>['status']): { text: string; dot: string } {
  if (status === 'open') return { text: 'Live', dot: colors.statusRunning };
  if (status === 'offline') return { text: 'Offline', dot: colors.statusOffline };
  return { text: 'Reconnecting', dot: colors.statusIdle };
}

const subStyle = { fontFamily: font.regular, fontSize: 13, color: colors.mute };
