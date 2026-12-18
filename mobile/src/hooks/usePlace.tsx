import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { reverseGeocode } from '../lib/places';

export function usePlace(lat?: number, lng?: number) {
  const enabled = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  return useQuery({
    queryKey: ['place', enabled ? lat!.toFixed(4) : '', enabled ? lng!.toFixed(4) : ''],
    queryFn: () => reverseGeocode(lat as number, lng as number),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

export function PlaceSpan({
  lat,
  lng,
  variant,
  style,
}: {
  lat: number;
  lng: number;
  variant: 'line' | 'short';
  style?: StyleProp<TextStyle>;
}) {
  const place = usePlace(lat, lng);
  return (
    <Text style={style} maxFontSizeMultiplier={1.3}>
      {place.data ? place.data[variant] : '…'}
    </Text>
  );
}
