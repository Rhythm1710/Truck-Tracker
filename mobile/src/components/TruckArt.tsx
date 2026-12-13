/**
 * Side view of the cab-over lorry. Each instance prefixes gradient and
 * filter ids so two trucks on one screen do not collide.
 */
import React from 'react';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  FeGaussianBlur,
  Filter,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

interface Props {
  width: number;
  prefix: string;
}

export function TruckArt({ width, prefix }: Props) {
  const height = (width * 128) / 320;
  const id = (name: string) => `${prefix}-${name}`;
  return (
    <Svg width={width} height={height} viewBox="0 0 320 128">
      <Defs>
        <LinearGradient id={id('body')} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#EEE9EB" />
        </LinearGradient>
        <LinearGradient id={id('cab')} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#E7E1E4" />
        </LinearGradient>
        <LinearGradient id={id('glass')} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#454150" />
          <Stop offset="1" stopColor="#1C1A22" />
        </LinearGradient>
        <LinearGradient id={id('red')} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#E5202E" />
          <Stop offset="1" stopColor="#C2101D" />
        </LinearGradient>
        <RadialGradient id={id('tyre')} cx="50%" cy="50%" r="50%">
          <Stop offset="0.6" stopColor="#2E2B35" />
          <Stop offset="1" stopColor="#15131A" />
        </RadialGradient>
        <Filter id={id('blur')} x="-20%" y="-300%" width="140%" height="700%">
          <FeGaussianBlur stdDeviation={3.5} />
        </Filter>
      </Defs>
      <Ellipse
        cx={162}
        cy={117}
        rx={140}
        ry={4.5}
        fill="#16141C"
        opacity={0.16}
        filter={`url(#${id('blur')})`}
      />
      <Path d="M14 26 a4 4 0 0 1 4 -4 h192 v70 H14 z" fill={`url(#${id('body')})`} stroke="#DCD5D8" />
      <G stroke="#E6E0E3" fill="none">
        <Path d="M16 36h192" />
        <Path d="M16 48h192" />
        <Path d="M16 60h192" />
        <Path d="M16 72h192" />
      </G>
      <Path d="M14 82 h196 v10 H14 z" fill={`url(#${id('red')})`} />
      <Path d="M14 82 h196" stroke="#fff" strokeOpacity={0.35} />
      <Rect x={22} y={92} width={270} height={6} rx={2} fill="#2A2730" />
      <Path d="M210 30 h14 c10 0 16 2 18 8 v2 h-32 z" fill={`url(#${id('red')})`} />
      <Path d="M210 40 h52 c7 0 12 3 15 9 l10 21 c1.5 3 2 6 2 9 v13 H210 z" fill={`url(#${id('cab')})`} stroke="#D6CFD2" />
      <Path d="M219 47 h40 c3.5 0 6 2 7.5 5 l7.5 16 h-55 z" fill={`url(#${id('glass')})`} />
      <Path d="M224 49 h9 l-11 17 h-3 v-15 z" fill="#fff" opacity={0.12} />
      <Path d="M243 72 v20" stroke="#D2CACE" />
      <Rect x={247} y={76} width={9} height={2.4} rx={1.2} fill="#B5ACB2" />
      <Path d="M214 44 v-4" stroke="#2A2730" strokeWidth={2} strokeLinecap="round" />
      <Rect x={211} y={44} width={5} height={11} rx={2} fill="#2A2730" />
      <Rect x={283} y={78} width={7} height={5} rx={2} fill="#FFB938" />
      <Rect x={282} y={89} width={12} height={7} rx={2.5} fill="#2A2730" />
      <Rect x={148} y={95} width={36} height={10} rx={5} fill="#CFC8CC" />
      <Rect x={103} y={92} width={4} height={16} rx={1.5} fill="#2A2730" />
      <Wheel cx={54} idName={id('tyre')} />
      <Wheel cx={82} idName={id('tyre')} />
      <Wheel cx={258} idName={id('tyre')} />
    </Svg>
  );
}

function Wheel({ cx, idName }: { cx: number; idName: string }) {
  return (
    <>
      <Circle cx={cx} cy={105} r={13} fill={`url(#${idName})`} />
      <Circle cx={cx} cy={105} r={6.5} fill="#DDD7DA" />
      <Circle cx={cx} cy={105} r={2.2} fill="#8E8690" />
    </>
  );
}
