/**
 * Fleet map.
 * Mappls when the SDK is configured, otherwise a drawn grid with the same
 * markers, route line, and geofence circles projected from real coordinates.
 * The route is a straight line: there is no history polyline in this build.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { PanResponder, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, dotColor, font, type Status } from '../theme';
import { Icon } from './Icon';
import {
  circlePolygon,
  createProjector,
  type LatLng,
  type Padding,
} from '../lib/geo';
import { getMappls, isMapplsReady } from '../lib/mappls';

export interface MapTruck {
  id: string;
  lat: number;
  lng: number;
  status: Status;
  plate: string;
  selected: boolean;
}

export interface MapFence {
  id: string;
  lat: number;
  lng: number;
  radiusM: number;
  name: string;
  selected: boolean;
}

export interface MapRoute {
  from: LatLng;
  to: LatLng;
}

export interface LiveMapHandle {
  getCenter: () => LatLng;
  recenter: () => void;
}

interface Props {
  trucks?: MapTruck[];
  fences?: MapFence[];
  route?: MapRoute | null;
  endPin?: boolean;
  pinSize?: number;
  halo?: number;
  labels?: boolean;
  interactive?: boolean;
  fitPadding?: Padding;
  /** Caps how far the schematic map zooms out, in metres, around `focus`. */
  maxSpanM?: number;
  focus?: LatLng | null;
  onSelectTruck?: (id: string) => void;
  onSelectFence?: (id: string) => void;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_PAD: Padding = { top: 24, right: 24, bottom: 24, left: 24 };

export const LiveMap = forwardRef<LiveMapHandle, Props>(function LiveMap(props, ref) {
  if (isMapplsReady() && getMappls()?.ShapeSource && getMappls()?.MapView) {
    return <MapplsMap {...props} ref={ref} />;
  }
  return <SchematicMap {...props} ref={ref} />;
});

const SchematicMap = forwardRef<LiveMapHandle, Props>(function SchematicMap({
  trucks = [],
  fences = [],
  route = null,
  endPin = false,
  pinSize = 44,
  halo = 14,
  labels = true,
  interactive = true,
  fitPadding = DEFAULT_PAD,
  maxSpanM,
  focus = null,
  onSelectTruck,
  onSelectFence,
  style,
}, ref) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panRef = useRef(pan);
  panRef.current = pan;

  const fitPoints = useMemo(() => {
    const pts: LatLng[] = [];
    for (const truck of trucks) pts.push(truck);
    for (const fence of fences) pts.push(fence);
    if (route) pts.push(route.from, route.to);
    return pts;
  }, [trucks, fences, route]);

  const projector = useMemo(
    () => createProjector(
      fitPoints,
      size.width || 1,
      size.height || 1,
      fitPadding,
      maxSpanM ? { maxSpanM, point: focus ?? undefined } : undefined,
    ),
    [fitPoints, size.width, size.height, fitPadding, maxSpanM, focus],
  );
  const projectorRef = useRef(projector);
  projectorRef.current = projector;
  const trucksRef = useRef(trucks);
  trucksRef.current = trucks;
  const fencesRef = useRef(fences);
  fencesRef.current = fences;
  const handlersRef = useRef({ onSelectTruck, onSelectFence });
  handlersRef.current = { onSelectTruck, onSelectFence };

  useImperativeHandle(ref, () => ({
    getCenter: () => {
      if (size.width < 2 || size.height < 2) return { lat: 28.6139, lng: 77.209 };
      return projectorRef.current.unproject(
        size.width / 2 - panRef.current.x,
        size.height / 2 - panRef.current.y,
      );
    },
    recenter: () => {
      panRef.current = { x: 0, y: 0 };
      setPan({ x: 0, y: 0 });
    },
  }), [size.width, size.height]);

  const pinSizeRef = useRef(pinSize);
  pinSizeRef.current = pinSize;
  const responderStart = useRef({ x: 0, y: 0 });
  const bound = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
    onPanResponderGrant: () => {
      responderStart.current = { ...panRef.current };
    },
    onPanResponderMove: (_, g) => {
      setPan({
        x: responderStart.current.x + g.dx,
        y: responderStart.current.y + g.dy,
      });
    },
    onPanResponderRelease: (e, g) => {
      const next = {
        x: responderStart.current.x + g.dx,
        y: responderStart.current.y + g.dy,
      };
      panRef.current = next;
      setPan(next);
      if (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6) return;
      const x = e.nativeEvent.locationX;
      const y = e.nativeEvent.locationY;
      const locate = (p: LatLng) => {
        const q = projectorRef.current.project(p);
        return { x: q.x + next.x, y: q.y + next.y };
      };
      for (const truck of [...trucksRef.current].reverse()) {
        const q = locate(truck);
        const r = truck.selected ? pinSizeRef.current / 2 + 8 : 18;
        if ((q.x - x) ** 2 + (q.y - y) ** 2 <= r * r) {
          handlersRef.current.onSelectTruck?.(truck.id);
          return;
        }
      }
      for (const fence of fencesRef.current) {
        const q = locate(fence);
        const rad = Math.max(projectorRef.current.metersToPx(fence.radiusM), 18);
        if ((q.x - x) ** 2 + (q.y - y) ** 2 <= rad * rad) {
          handlersRef.current.onSelectFence?.(fence.id);
          return;
        }
      }
    },
  })).current;

  const touch = interactive ? bound.panHandlers : undefined;

  const at = (p: LatLng) => projector.project(p);
  const showRoute = route
    && Number.isFinite(route.from.lat)
    && Number.isFinite(route.to.lat)
    && (Math.abs(route.from.lat - route.to.lat) > 1e-6 || Math.abs(route.from.lng - route.to.lng) > 1e-6);

  return (
    <View
      style={[{ flex: 1, backgroundColor: colors.mapBase, overflow: 'hidden' }, style]}
      accessibilityLabel="Map"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
      }}
      {...touch}
    >
      {size.width > 0 && (
        <Svg width={size.width} height={size.height}>
          <G transform={`translate(${pan.x} ${pan.y})`}>
            <Basemap width={size.width} height={size.height} />
            {fences.map((fence) => {
              const q = at(fence);
              const r = Math.max(projector.metersToPx(fence.radiusM), 1);
              return (
                <Circle
                  key={fence.id}
                  cx={q.x}
                  cy={q.y}
                  r={r}
                  fill={fence.selected ? colors.redTint12 : colors.redTint06}
                  stroke={colors.red}
                  strokeWidth={fence.selected ? 2 : 1.5}
                  strokeDasharray={fence.selected ? undefined : '5 5'}
                />
              );
            })}
            {showRoute && route ? (
              <>
                <Line
                  x1={at(route.from).x}
                  y1={at(route.from).y}
                  x2={at(route.to).x}
                  y2={at(route.to).y}
                  stroke={colors.red}
                  strokeWidth={4}
                  strokeLinecap="round"
                />
                <Circle
                  cx={at(route.from).x}
                  cy={at(route.from).y}
                  r={6}
                  fill="#fff"
                  stroke={colors.red}
                  strokeWidth={3.5}
                />
              </>
            ) : null}
            {fences.map((fence) => (
              <ZonePin key={`pin-${fence.id}`} x={at(fence).x} y={at(fence).y} name={fence.name} />
            ))}
            {trucks.map((truck) => (
              truck.selected ? (
                <SelectedPin key={truck.id} x={at(truck).x} y={at(truck).y} size={pinSize} halo={halo} />
              ) : (
                <StatusPin
                  key={truck.id}
                  x={at(truck).x}
                  y={at(truck).y}
                  color={dotColor(truck.status)}
                  plate={labels ? truck.plate : ''}
                />
              )
            ))}
            {endPin && route ? (
              <SelectedPin x={at(route.to).x} y={at(route.to).y} size={pinSize} halo={halo} />
            ) : null}
          </G>
        </Svg>
      )}
    </View>
  );
});

function Basemap({ width, height }: { width: number; height: number }) {
  const span = Math.max(width, height) * 2.4;
  const step = 48;
  const lines: React.ReactNode[] = [];
  for (let i = -span; i <= span; i += step) {
    const major = Math.round(i / step) % 5 === 0;
    const w = major ? 10 : 4.5;
    lines.push(
      <Line key={`v${i}`} x1={i} y1={-span} x2={i} y2={span} stroke="#fff" strokeWidth={w} />,
      <Line key={`h${i}`} x1={-span} y1={i} x2={span} y2={i} stroke="#fff" strokeWidth={w} />,
    );
  }
  return (
    <G>
      <Rect x={-span} y={-span} width={span * 2} height={span * 2} fill={colors.mapBase} />
      <G transform={`rotate(-16 ${width / 2} ${height / 2})`}>
        <Rect x={width * 0.58} y={height * 0.16} width={72} height={58} rx={14} fill={colors.park} />
        <Rect x={width * 0.08} y={height * 0.58} width={110} height={46} rx={14} fill={colors.park} />
        <Path
          d={`M ${-span} ${height * 0.7} C ${width * 0.25} ${height * 0.35}, ${width * 0.7} ${height * 0.95}, ${span} ${height * 0.48}`}
          stroke={colors.water}
          strokeWidth={24}
          fill="none"
          strokeLinecap="round"
        />
        {lines}
      </G>
    </G>
  );
}

function StatusPin({ x, y, color, plate }: { x: number; y: number; color: string; plate: string }) {
  const w = plate ? Math.ceil(plate.length * 6.4 + 16) : 0;
  return (
    <G x={x} y={y}>
      <Circle cx={0} cy={2} r={8} fill="rgba(21,19,26,0.18)" />
      <Circle cx={0} cy={0} r={8} fill="#fff" />
      <Circle cx={0} cy={0} r={5} fill={color} />
      {plate ? (
        <>
          <Rect x={-w / 2} y={22} width={w} height={17} rx={8} fill="#fff" />
          <SvgText
            x={0}
            y={34}
            textAnchor="middle"
            fontSize={11}
            fontFamily={font.semibold}
            fill={colors.ink}
          >
            {plate}
          </SvgText>
        </>
      ) : null}
    </G>
  );
}

function ZonePin({ x, y, name }: { x: number; y: number; name: string }) {
  const w = Math.ceil(name.length * 6.4 + 16);
  return (
    <G x={x} y={y}>
      <Circle cx={0} cy={0} r={6} fill="#fff" />
      <Circle cx={0} cy={0} r={4} fill={colors.red} />
      <Rect x={-w / 2} y={20} width={w} height={17} rx={8} fill="#fff" />
      <SvgText
        x={0}
        y={32}
        textAnchor="middle"
        fontSize={11}
        fontFamily={font.semibold}
        fill={colors.ink}
      >
        {name}
      </SvgText>
    </G>
  );
}

function SelectedPin({ x, y, size, halo }: { x: number; y: number; size: number; halo: number }) {
  const outer = size / 2;
  const scale = (size * 0.46) / 24;
  return (
    <G x={x} y={y}>
      <Circle cx={0} cy={0} r={outer + halo} fill={colors.redTint12} />
      <Circle cx={0} cy={4} r={outer} fill="rgba(229,32,46,0.3)" />
      <Circle
        cx={0}
        cy={0}
        r={outer - 1.5}
        fill={colors.red}
        stroke="#fff"
        strokeWidth={3}
      />
      <G transform={`translate(${-12 * scale} ${-12 * scale}) scale(${scale})`}>
        <Path d="M2.5 6.5h11v9h-11z" stroke="#fff" strokeWidth={1.7} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M13.5 9.5h4l3 3.2v2.8h-7" stroke="#fff" strokeWidth={1.7} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={7} cy={17.5} r={2} stroke="#fff" strokeWidth={1.7} fill="none" />
        <Circle cx={17} cy={17.5} r={2} stroke="#fff" strokeWidth={1.7} fill="none" />
      </G>
    </G>
  );
}

const MapplsMap = forwardRef<LiveMapHandle, Props>(function MapplsMap({
  trucks = [],
  fences = [],
  route = null,
  endPin = false,
  pinSize = 44,
  halo = 14,
  labels = true,
  onSelectTruck,
  onSelectFence,
  style,
}, ref) {
  const Mappls = getMappls();
  const cameraRef = useRef<{ setCamera?: (opts: object) => void } | null>(null);
  const centerRef = useRef<LatLng>(trucks.find((t) => t.selected) ?? trucks[0] ?? { lat: 28.6139, lng: 77.209 });
  const [follow, setFollow] = useState(true);
  const selected = trucks.find((t) => t.selected);

  useImperativeHandle(ref, () => ({
    getCenter: () => centerRef.current,
    recenter: () => {
      setFollow(true);
      const target = selected ?? trucks[0];
      if (!target || !cameraRef.current?.setCamera) return;
      centerRef.current = target;
      cameraRef.current.setCamera({
        centerCoordinate: [target.lng, target.lat],
        zoomLevel: 13,
        animationDuration: 600,
      });
    },
  }), [selected, trucks]);

  if (!Mappls) return <View style={[{ flex: 1, backgroundColor: colors.mapBase }, style]} />;
  const { MapView, Camera, PointAnnotation, ShapeSource, FillLayer, LineLayer } = Mappls;

  const fenceFeatures = (list: MapFence[]) => ({
    type: 'FeatureCollection' as const,
    features: list.map((fence) => ({
      type: 'Feature' as const,
      properties: { id: fence.id },
      geometry: { type: 'Polygon' as const, coordinates: [circlePolygon(fence, fence.radiusM)] },
    })),
  });
  const selectedFences = fences.filter((f) => f.selected);
  const otherFences = fences.filter((f) => !f.selected);
  const routeShape = route ? {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'LineString' as const,
      coordinates: [
        [route.from.lng, route.from.lat],
        [route.to.lng, route.to.lat],
      ],
    },
  } : null;

  useEffect(() => {
    if (!follow || !selected || !cameraRef.current?.setCamera) return;
    centerRef.current = selected;
    cameraRef.current.setCamera({
      centerCoordinate: [selected.lng, selected.lat],
      animationDuration: 700,
    });
  }, [follow, selected]);

  const initial = selected ?? trucks[0] ?? centerRef.current;

  return (
    <View style={[{ flex: 1 }, style]}>
      <MapView
        style={{ flex: 1 }}
        logoEnabled
        compassEnabled={false}
        onRegionDidChange={(feature: { properties?: { visibleBounds?: [[number, number], [number, number]]; isUserInteraction?: boolean } }) => {
          const props = feature?.properties;
          const bounds = props?.visibleBounds;
          if (bounds) {
            const [ne, sw] = bounds;
            centerRef.current = { lng: (ne[0] + sw[0]) / 2, lat: (ne[1] + sw[1]) / 2 };
          }
          if (props?.isUserInteraction) setFollow(false);
        }}
      >
        <Camera
          ref={cameraRef}
          defaultSettings={{ centerCoordinate: [initial.lng, initial.lat], zoomLevel: 12 }}
          followUserLocation={false}
          animationMode="flyTo"
        />
        {routeShape && ShapeSource && LineLayer ? (
          <ShapeSource id="trip-route" shape={routeShape}>
            <LineLayer id="trip-route-line" style={{ lineColor: colors.red, lineWidth: 4, lineCap: 'round' }} />
          </ShapeSource>
        ) : null}
        {otherFences.length > 0 && ShapeSource && FillLayer && LineLayer ? (
          <ShapeSource id="fences-rest" shape={fenceFeatures(otherFences)}>
            <FillLayer id="fences-rest-fill" style={{ fillColor: colors.redTint06 }} />
            <LineLayer id="fences-rest-line" style={{ lineColor: colors.red, lineWidth: 1.5, lineDasharray: [2, 2] }} />
          </ShapeSource>
        ) : null}
        {selectedFences.length > 0 && ShapeSource && FillLayer && LineLayer ? (
          <ShapeSource id="fences-on" shape={fenceFeatures(selectedFences)}>
            <FillLayer id="fences-on-fill" style={{ fillColor: colors.redTint12 }} />
            <LineLayer id="fences-on-line" style={{ lineColor: colors.red, lineWidth: 2 }} />
          </ShapeSource>
        ) : null}
        {trucks.map((truck) => (
          <PointAnnotation
            key={`${truck.id}-${truck.selected}-${truck.status}`}
            id={truck.id}
            coordinate={[truck.lng, truck.lat]}
            onSelected={() => onSelectTruck?.(truck.id)}
          >
            {truck.selected ? (
              <PinView size={pinSize} halo={halo} />
            ) : (
              <DotView color={dotColor(truck.status)} plate={labels ? truck.plate : ''} />
            )}
          </PointAnnotation>
        ))}
        {endPin && route ? (
          <PointAnnotation id="route-end" coordinate={[route.to.lng, route.to.lat]}>
            <PinView size={pinSize} halo={halo} />
          </PointAnnotation>
        ) : null}
        {fences.map((fence) => (
          <PointAnnotation
            key={`fence-${fence.id}`}
            id={`fence-${fence.id}`}
            coordinate={[fence.lng, fence.lat]}
            onSelected={() => onSelectFence?.(fence.id)}
          >
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors.red, borderWidth: 2, borderColor: '#fff' }} />
            </View>
          </PointAnnotation>
        ))}
      </MapView>
    </View>
  );
});

function PinView({ size, halo }: { size: number; halo: number }) {
  const box = size + halo * 2;
  return (
    <View style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute',
        width: box,
        height: box,
        borderRadius: box / 2,
        backgroundColor: colors.redTint12,
      }}
      />
      <View style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.red,
        borderWidth: 3,
        borderColor: '#fff',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      >
        <Icon name="truck" color="#fff" size={size * 0.5} />
      </View>
    </View>
  );
}

function DotView({ color, plate }: { color: string; plate: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      </View>
      {plate ? (
        <View style={{ marginTop: 6, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
          <Text style={{ fontFamily: font.semibold, fontSize: 11, color: colors.ink }}>{plate}</Text>
        </View>
      ) : null}
    </View>
  );
}
