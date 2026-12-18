/**
 * Account geofences. Circles are name + lat/lng + radiusM.
 * "+" drops a pin at the current map centre, then asks for a name and radius.
 */
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { createGeofence, deleteGeofence, listGeofences, listTrucks } from '../lib/api';
import { insideCircle, type LatLng } from '../lib/geo';
import { formatRadius, plural } from '../lib/format';
import { statusFromPosition } from '../lib/types';
import type { Geofence } from '../lib/types';
import { colors, font, shadow } from '../theme';
import { haptics } from '../lib/haptics';
import { Icon } from '../components/Icon';
import { LiveMap, type LiveMapHandle, type MapFence } from '../components/LiveMap';
import { EmptyNote, PrimaryButton, RoundButton, SheetHandle } from '../components/Chrome';
import { SwipeRow } from '../components/SwipeRow';

const PAD = { top: 120, right: 48, bottom: 300, left: 48 };
const RADIUS_MIN = 50;
const RADIUS_MAX = 5000;
const RADIUS_STEP = 50;

export function GeofencesScreen() {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<LiveMapHandle>(null);
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<LatLng | null>(null);
  const [name, setName] = useState('');
  const [radius, setRadius] = useState(300);
  const [focused, setFocused] = useState(false);

  const fencesQuery = useQuery({ queryKey: ['geofences'], queryFn: listGeofences });
  const trucksQuery = useQuery({ queryKey: ['trucks'], queryFn: listTrucks });
  const fences = fencesQuery.data ?? [];
  const trucks = trucksQuery.data ?? [];

  const activeId = selectedId && fences.some((f) => f.id === selectedId) ? selectedId : fences[0]?.id ?? null;

  const inside = useMemo(() => {
    const counts = new Map<string, number>();
    for (const fence of fences) {
      let n = 0;
      for (const truck of trucks) {
        if (!truck.latest) continue;
        if (insideCircle(truck.latest, fence, fence.radiusM)) n += 1;
      }
      counts.set(fence.id, n);
    }
    return counts;
  }, [fences, trucks]);

  const mapFences: MapFence[] = fences.map((fence) => ({
    id: fence.id,
    lat: fence.lat,
    lng: fence.lng,
    radiusM: fence.radiusM,
    name: fence.name,
    selected: !draft && fence.id === activeId,
  }));
  if (draft) {
    mapFences.push({
      id: 'draft',
      lat: draft.lat,
      lng: draft.lng,
      radiusM: radius,
      name: name.trim() || 'New zone',
      selected: true,
    });
  }

  const markers = trucks
    .filter((truck) => truck.latest)
    .map((truck) => ({
      id: truck.device.id,
      lat: truck.latest!.lat,
      lng: truck.latest!.lng,
      status: statusFromPosition(truck.latest),
      plate: truck.device.plate,
      selected: false,
    }));

  const create = useMutation({
    mutationFn: createGeofence,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['geofences'] });
      setSelectedId(created.id);
      setDraft(null);
      setName('');
      setRadius(300);
    },
    onError: () => {
      Alert.alert('Could not save', 'Check the connection and try again.');
    },
  });

  const remove = useMutation({
    mutationFn: deleteGeofence,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['geofences'] });
    },
    onError: () => {
      Alert.alert('Could not save', 'Check the connection and try again.');
    },
  });

  function askDelete(fence: Geofence) {
    haptics.tap();
    Alert.alert(
      `Delete ${fence.name}?`,
      'Trucks will stop getting enter and exit alerts for this zone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(fence.id) },
      ],
    );
  }

  function startAdd() {
    const center = mapRef.current?.getCenter() ?? { lat: 28.6139, lng: 77.209 };
    setDraft(center);
    setName('');
    setRadius(300);
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.mapBase }}>
      <LiveMap
        ref={mapRef}
        fences={mapFences}
        trucks={markers}
        fitPadding={PAD}
        maxSpanM={14000}
        focus={draft ?? fences.find((fence) => fence.id === activeId) ?? null}
        onSelectFence={(id) => {
          if (id === 'draft') return;
          haptics.tap();
          setSelectedId(id);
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
        <View style={bar}>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 16, color: colors.ink }}>Geofences</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute }}>
            {plural(fences.length, 'zone')}
          </Text>
        </View>
        <RoundButton size={48} tone="red" label="Add zone" onPress={startAdd}>
          <Icon name="plus" color="#fff" />
        </RoundButton>
      </View>

      <View style={[sheet, { bottom: 104 + insets.bottom }]}>
        <SheetHandle marginBottom={6} />
        {fencesQuery.isLoading ? (
          <ActivityIndicator color={colors.mute} style={{ marginVertical: 24 }} />
        ) : fencesQuery.isError ? (
          <>
            <EmptyNote title="Could not load zones" body="Check the connection and try again." />
            <PrimaryButton label="Try again" onPress={() => { fencesQuery.refetch(); }} />
          </>
        ) : fences.length === 0 ? (
          <EmptyNote title="No zones yet" body="Tap + to add a zone. It alerts when any truck enters or leaves." />
        ) : (
          <View style={{ maxHeight: 280 }}>
            {fences.map((fence, index) => {
              const n = inside.get(fence.id) ?? 0;
              const on = fence.id === activeId;
              return (
                <SwipeRow key={fence.id} deleteLabel={`Delete ${fence.name}`} onDelete={() => askDelete(fence)}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${fence.name}, ${formatRadius(fence.radiusM)}`}
                    onPress={() => {
                      haptics.tap();
                      setSelectedId(fence.id);
                    }}
                    style={({ pressed }) => [{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 14,
                      paddingHorizontal: 4,
                      borderTopWidth: index === 0 ? 0 : 1,
                      borderTopColor: colors.line,
                    }, pressed && { opacity: 0.72 }]}
                  >
                    {on ? <View style={{ width: 3, height: 30, borderRadius: 2, backgroundColor: colors.red, marginLeft: -4 }} /> : null}
                    <View style={{ flex: 1 }}>
                      <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.semibold, fontSize: 15, color: colors.ink }}>{fence.name}</Text>
                      <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, marginTop: 2 }}>
                        {formatRadius(fence.radiusM)}
                      </Text>
                    </View>
                    {n > 0 ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.statusRunning }} />
                        <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 13, color: colors.ink2 }}>
                          {n === 1 ? '1 truck inside' : `${n} trucks inside`}
                        </Text>
                      </View>
                    ) : (
                      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute }}>Empty</Text>
                    )}
                  </Pressable>
                </SwipeRow>
              );
            })}
          </View>
        )}
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 12, color: colors.mute, textAlign: 'center', marginTop: 8 }}>
          Each zone alerts on enter and exit, for every truck.
        </Text>
      </View>

      <Modal visible={draft != null} transparent animationType="fade" onRequestClose={() => setDraft(null)}>
        <Pressable style={scrim} onPress={() => setDraft(null)}>
          <Pressable style={dialog} onPress={() => {}}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.bold, fontSize: 20, letterSpacing: -0.3, color: colors.ink }}>New zone</Text>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, marginTop: 4 }}>
              The pin is at the centre of the map. Pan the map first if you need a different place.
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Zone name"
              placeholderTextColor={colors.mute}
              maxLength={80}
              autoFocus
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              accessibilityLabel="Zone name"
              style={{
                marginTop: 16,
                height: 50,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: focused ? colors.ink : colors.ghost,
                paddingHorizontal: 16,
                fontFamily: font.regular,
                fontSize: 15,
                color: colors.ink,
              }}
            />
            <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 12, color: colors.mute, marginTop: 16 }}>
              {`Radius · ${Math.round(radius)} m`}
            </Text>
            <RadiusSlider value={radius} onChange={setRadius} />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <View style={{ flex: 1 }}>
                <RoundlessGhost label="Cancel" onPress={() => setDraft(null)} />
              </View>
              <View style={{ flex: 1.4 }}>
                <PrimaryButton
                  label={create.isPending ? 'Saving…' : 'Save zone'}
                  disabled={create.isPending || name.trim().length === 0}
                  onPress={() => {
                    if (!draft) return;
                    create.mutate({ name: name.trim(), lat: draft.lat, lng: draft.lng, radiusM: radius });
                  }}
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function RadiusSlider({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const width = useRef(1);
  function setFromX(x: number) {
    const t = Math.min(1, Math.max(0, x / width.current));
    const raw = RADIUS_MIN + t * (RADIUS_MAX - RADIUS_MIN);
    const stepped = Math.round(raw / RADIUS_STEP) * RADIUS_STEP;
    onChange(Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, stepped)));
  }
  const pct = ((value - RADIUS_MIN) / (RADIUS_MAX - RADIUS_MIN)) * 100;
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel="Radius"
      accessibilityValue={{ min: RADIUS_MIN, max: RADIUS_MAX, now: value }}
      onLayout={(e) => { width.current = e.nativeEvent.layout.width; }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => setFromX(e.nativeEvent.locationX)}
      onResponderMove={(e) => setFromX(e.nativeEvent.locationX)}
      style={{ height: 44, justifyContent: 'center', marginTop: 8 }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.line }}>
        <View style={{ width: `${pct}%`, height: 4, borderRadius: 2, backgroundColor: colors.ink }} />
      </View>
      <View style={{
        position: 'absolute',
        left: `${pct}%`,
        marginLeft: -14,
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: '#fff',
        borderWidth: 2,
        borderColor: colors.ink,
      }}
      />
    </View>
  );
}

function RoundlessGhost({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [{
        height: 50,
        borderRadius: 25,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: colors.ghost,
        backgroundColor: colors.card,
      }, pressed && { opacity: 0.72 }]}
    >
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 15, color: colors.ink }}>{label}</Text>
    </Pressable>
  );
}

const bar = {
  flex: 1,
  height: 48,
  borderRadius: 24,
  backgroundColor: colors.card,
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  justifyContent: 'space-between' as const,
  paddingHorizontal: 18,
  ...shadow.card,
};
const sheet = {
  position: 'absolute' as const,
  left: 12,
  right: 12,
  backgroundColor: colors.card,
  borderRadius: 28,
  paddingTop: 10,
  paddingHorizontal: 20,
  paddingBottom: 14,
  zIndex: 30,
  ...shadow.card,
};
const scrim = { flex: 1, backgroundColor: 'rgba(21,19,26,0.28)', justifyContent: 'flex-end' as const };
const dialog = {
  backgroundColor: colors.card,
  borderTopLeftRadius: 28,
  borderTopRightRadius: 28,
  paddingHorizontal: 20,
  paddingTop: 22,
  paddingBottom: 28,
};
