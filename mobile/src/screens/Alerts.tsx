/**
 * Alerts tab. Wording stays in lib/alerts.ts. "Got it" shows Saving…
 * while the ack is in flight, then the row moves to Seen.
 */
import React, { useCallback, useEffect, useState } from 'react';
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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { acknowledgeAlert, listAlerts } from '../lib/api';
import { alertBody, alertTitle } from '../lib/alerts';
import { formatRelativeTime, type FleetAlert } from '../lib/types';
import { colors, font, shadow } from '../theme';
import { haptics } from '../lib/haptics';
import { Icon, type IconName } from '../components/Icon';
import { EmptyNote } from '../components/Chrome';

export function AlertsScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [, setTick] = useState(0);
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const alertsQuery = useQuery({
    queryKey: ['alerts'],
    queryFn: () => listAlerts(),
  });
  const rows = alertsQuery.data ?? [];
  const fresh = rows.filter((row) => !row.acknowledged);
  const seen = rows.filter((row) => row.acknowledged);

  const ack = useMutation({
    mutationFn: (id: string) => acknowledgeAlert(id),
    onMutate: (id) => setPendingId(id),
    onSuccess: (updated) => {
      queryClient.setQueryData<FleetAlert[]>(['alerts'], (prev) =>
        prev?.map((row) => (row.id === updated.id ? { ...row, ...updated, acknowledged: true } : row)),
      );
    },
    onError: () => {
      Alert.alert('Could not save', 'Check the connection and try again.');
    },
    onSettled: () => setPendingId(null),
  });

  const onAck = useCallback((id: string) => {
    haptics.tap();
    ack.mutate(id);
  }, [ack]);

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
          refreshing={alertsQuery.isFetching && !alertsQuery.isLoading}
          tintColor={colors.ink}
          onRefresh={() => {
            haptics.tap();
            alertsQuery.refetch();
          }}
        />
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text maxFontSizeMultiplier={1.3} style={pageTitle}>Alerts</Text>
        {alertsQuery.isSuccess ? (
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 14, color: colors.mute }}>
            {`${fresh.length} new`}
          </Text>
        ) : null}
      </View>

      {alertsQuery.isLoading ? (
        <ActivityIndicator color={colors.mute} style={{ marginTop: 48 }} />
      ) : alertsQuery.isError ? (
        <EmptyNote title="Could not load alerts" body="Pull down to try again." />
      ) : rows.length === 0 ? (
        <EmptyNote title="No alerts" body="Geofence, idle, and over-speed alerts show up here." />
      ) : (
        <>
          {fresh.length > 0 ? (
            <Section title="New">
              {fresh.map((row, index) => (
                <AlertRow
                  key={row.id}
                  alert={row}
                  first={index === 0}
                  pending={pendingId === row.id}
                  onAck={() => onAck(row.id)}
                />
              ))}
            </Section>
          ) : null}
          {seen.length > 0 ? (
            <Section title="Seen">
              {seen.map((row, index) => (
                <AlertRow key={row.id} alert={row} first={index === 0} pending={false} />
              ))}
            </Section>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View>
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 13, color: colors.mute, marginTop: 22, marginBottom: 10, marginHorizontal: 4 }}>
        {title}
      </Text>
      <View style={card}>{children}</View>
    </View>
  );
}

function AlertRow({
  alert,
  first,
  pending,
  onAck,
}: {
  alert: FleetAlert;
  first: boolean;
  pending: boolean;
  onAck?: () => void;
}) {
  const seen = alert.acknowledged;
  const tone = toneFor(alert.type);
  const title = alertTitle(alert.type, alert.details);
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingVertical: 16,
      paddingHorizontal: 18,
      borderTopWidth: first ? 0 : 1,
      borderTopColor: colors.line,
    }}
    >
      <View style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.line,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: seen ? 0.6 : 1,
      }}
      >
        <Icon name={tone.icon} size={18} color={tone.color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
            <Text
              maxFontSizeMultiplier={1.3}
              style={{
                fontFamily: seen ? font.medium : font.semibold,
                fontSize: 15,
                color: seen ? colors.ink2 : colors.ink,
              }}
            >
              {title}
            </Text>
            {seen ? null : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.red }} />}
          </View>
          <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.regular, fontSize: 12, color: colors.mute }}>
            {formatRelativeTime(alert.at)}
          </Text>
        </View>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.regular, fontSize: 13, color: colors.mute, marginTop: 2 }}>
          {alertBody(alert.type, alert.details, alert.plate)}
        </Text>
        {seen || !onAck ? null : (
          <PressableGotIt pending={pending} label={title} onPress={onAck} />
        )}
      </View>
    </View>
  );
}

function PressableGotIt({ pending, label, onPress }: { pending: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Acknowledge ${label}`}
      accessibilityState={{ disabled: pending, busy: pending }}
      disabled={pending}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [{
        marginTop: 10,
        alignSelf: 'flex-start',
        height: 32,
        paddingHorizontal: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.ghost,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pending ? 0.45 : pressed ? 0.72 : 1,
      }]}
    >
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.semibold, fontSize: 13, color: colors.red }}>
        {pending ? 'Saving…' : 'Got it'}
      </Text>
    </Pressable>
  );
}

function toneFor(type: string): { icon: IconName; color: string } {
  switch (type) {
    case 'overspeed':
      return { icon: 'speed', color: colors.red };
    case 'idle':
      return { icon: 'idle', color: colors.statusIdle };
    case 'geofence_exit':
      return { icon: 'exit', color: colors.statusStopped };
    default:
      return { icon: 'enter', color: colors.statusRunning };
  }
}

const pageTitle = { fontFamily: font.bold, fontSize: 28, letterSpacing: -0.6, color: colors.ink };
const card = { backgroundColor: colors.card, borderRadius: 22, ...shadow.card };
