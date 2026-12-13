/**
 * Alerts — recent geofence, idle, and over-speed episodes, with acknowledge.
 * One row per episode. Newest first. Same type scale and contrast as Home.
 */
import React, { useCallback, useEffect, useReducer } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  Pressable,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../../App';
import { acknowledgeAlert, listAlerts } from '../lib/api';
import { alertBody, alertTitle } from '../lib/alerts';
import { formatRelativeTime } from '../lib/types';
import type { FleetAlert } from '../lib/types';
import { haptics } from '../lib/haptics';
import { colors, fontSize, fontWeight, minTouchTarget, radius, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Alerts'>;

export function AlertsScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['alerts'],
    queryFn: () => listAlerts(),
  });

  const ack = useMutation({
    mutationFn: (id: string) => acknowledgeAlert(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: () => {
      Alert.alert('Could not save', 'Check the connection and try again.');
    },
  });

  const onAck = useCallback((id: string) => {
    haptics.tap();
    ack.mutate(id);
  }, [ack]);

  const renderItem = useCallback(({ item }: { item: FleetAlert }) => (
    <AlertRow
      alert={item}
      pending={ack.isPending && ack.variables === item.id}
      onAck={() => onAck(item.id)}
    />
  ), [ack.isPending, ack.variables, onAck]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => { haptics.tap(); navigation.goBack(); }}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back to trucks"
        >
          <Text style={styles.backArrow} maxFontSizeMultiplier={1.3}>←</Text>
        </Pressable>
        <Text style={styles.title} maxFontSizeMultiplier={1.3}>Alerts</Text>
      </View>

      <FlatList
        data={data ?? []}
        keyExtractor={(a) => a.id}
        renderItem={renderItem}
        contentContainerStyle={[styles.list, { paddingBottom: spacing['2xl'] + insets.bottom }]}
        ItemSeparatorComponent={Separator}
        refreshControl={
          <RefreshControl
            refreshing={isFetching && !isLoading}
            onRefresh={() => { haptics.tap(); refetch(); }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.loader}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <EmptyState failed={isError} />
          )
        }
      />
    </SafeAreaView>
  );
}

function AlertRow({ alert, pending, onAck }: { alert: FleetAlert; pending: boolean; onAck: () => void }) {
  const tone = toneFor(alert.type);
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={[styles.chip, { backgroundColor: tone.bg }]}>
          <View style={[styles.dot, { backgroundColor: tone.fg }]} />
          <Text style={[styles.chipText, { color: tone.fg }]} maxFontSizeMultiplier={1.2}>{tone.label}</Text>
        </View>
        <Text style={styles.when} maxFontSizeMultiplier={1.2}>{formatRelativeTime(alert.at)}</Text>
      </View>
      <Text style={styles.cardTitle} maxFontSizeMultiplier={1.3}>{alertTitle(alert.type, alert.details)}</Text>
      <Text style={styles.cardBody} maxFontSizeMultiplier={1.3}>{alertBody(alert.type, alert.details, alert.plate)}</Text>
      {alert.acknowledged ? (
        <Text style={styles.seen} maxFontSizeMultiplier={1.2}>Seen</Text>
      ) : (
        <Pressable
          onPress={onAck}
          disabled={pending}
          accessibilityRole="button"
          accessibilityLabel={`Acknowledge ${alertTitle(alert.type, alert.details)}`}
          style={({ pressed }) => [styles.ack, (pressed || pending) && styles.pressed]}
        >
          <Text style={styles.ackText} maxFontSizeMultiplier={1.2}>{pending ? 'Saving…' : 'Got it'}</Text>
        </Pressable>
      )}
    </View>
  );
}

function toneFor(type: string): { fg: string; bg: string; label: string } {
  switch (type) {
    case 'overspeed':
      return { fg: colors.statusStopped, bg: colors.statusStoppedBg, label: 'Speed' };
    case 'idle':
      return { fg: colors.statusIdle, bg: colors.statusIdleBg, label: 'Idle' };
    default:
      return { fg: colors.primary, bg: colors.surfaceAlt, label: 'Fence' };
  }
}

function Separator() {
  return <View style={{ height: spacing.md }} />;
}

function EmptyState({ failed }: { failed: boolean }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle} maxFontSizeMultiplier={1.3}>
        {failed ? 'Could not load alerts' : 'No alerts'}
      </Text>
      <Text style={styles.emptyBody} maxFontSizeMultiplier={1.3}>
        {failed
          ? 'Pull down to try again.'
          : 'Geofence, idle, and over-speed alerts show up here.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: minTouchTarget,
    height: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backArrow: { fontSize: 28, color: colors.textPrimary },
  title: {
    fontSize: fontSize.display,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.6,
    color: colors.textPrimary,
  },
  pressed: { opacity: 0.7 },
  list: { padding: spacing.lg, flexGrow: 1 },
  loader: { paddingTop: spacing['4xl'], alignItems: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  dot: { width: 8, height: 8, borderRadius: 99 },
  chipText: { fontSize: fontSize.small, fontWeight: fontWeight.semibold },
  when: { fontSize: fontSize.small, color: colors.textSecondary, fontWeight: fontWeight.medium },
  cardTitle: {
    fontSize: fontSize.subtitle,
    fontWeight: fontWeight.bold,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  cardBody: { fontSize: fontSize.body, color: colors.textSecondary, lineHeight: 22 },
  seen: {
    marginTop: spacing.md,
    fontSize: fontSize.body,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
  },
  ack: {
    marginTop: spacing.md,
    minHeight: minTouchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  ackText: { color: colors.primaryText, fontSize: fontSize.bodyLg, fontWeight: fontWeight.semibold },
  empty: {
    alignItems: 'center',
    paddingTop: spacing['4xl'],
    paddingHorizontal: spacing['2xl'],
    gap: spacing.md,
  },
  emptyTitle: { fontSize: fontSize.title, fontWeight: fontWeight.bold, color: colors.textPrimary },
  emptyBody: { fontSize: fontSize.body, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 },
});
