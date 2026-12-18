/**
 * 24-unit line icons from the v2 screens. 22px, stroke 1.7, round caps.
 */
import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../theme';

export type IconName =
  | 'pin'
  | 'route'
  | 'truck'
  | 'fence'
  | 'bell'
  | 'crosshair'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'plus'
  | 'speed'
  | 'idle'
  | 'enter'
  | 'exit';

interface Props {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function Icon({ name, size = 22, color = colors.ink, strokeWidth = 1.7 }: Props) {
  const pen = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none' as const,
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {name === 'pin' && (
        <>
          <Path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z" {...pen} />
          <Circle cx={12} cy={9.5} r={2.6} {...pen} />
        </>
      )}
      {name === 'route' && (
        <>
          <Circle cx={6} cy={18} r={2.3} {...pen} />
          <Circle cx={18} cy={6} r={2.3} {...pen} />
          <Path d="M8.3 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.7" {...pen} />
        </>
      )}
      {name === 'truck' && (
        <>
          <Path d="M2.5 6.5h11v9h-11z" {...pen} />
          <Path d="M13.5 9.5h4l3 3.2v2.8h-7" {...pen} />
          <Circle cx={7} cy={17.5} r={2} {...pen} />
          <Circle cx={17} cy={17.5} r={2} {...pen} />
        </>
      )}
      {name === 'fence' && (
        <>
          <Circle cx={12} cy={12} r={9} strokeDasharray="3.2 3.2" {...pen} />
          <Circle cx={12} cy={12} r={2.6} {...pen} />
        </>
      )}
      {name === 'bell' && (
        <>
          <Path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" {...pen} />
          <Path d="M10 21h4" {...pen} />
        </>
      )}
      {name === 'crosshair' && (
        <>
          <Circle cx={12} cy={12} r={3.5} {...pen} />
          <Circle cx={12} cy={12} r={8} {...pen} />
          <Path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" {...pen} />
        </>
      )}
      {name === 'chevronLeft' && <Path d="M15 6L9 12L15 18" {...pen} />}
      {name === 'chevronRight' && <Path d="M9 6l6 6-6 6" {...pen} />}
      {name === 'chevronDown' && <Path d="M6 9l6 6 6-6" {...pen} />}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...pen} />}
      {name === 'speed' && (
        <>
          <Path d="M4 17a8.5 8.5 0 1 1 16 0" {...pen} />
          <Path d="M12 14l4-5" {...pen} />
        </>
      )}
      {name === 'idle' && (
        <>
          <Circle cx={12} cy={12} r={9} {...pen} />
          <Path d="M10 9v6M14 9v6" {...pen} />
        </>
      )}
      {name === 'enter' && (
        <>
          <Path d="M10 17l5-5-5-5" {...pen} />
          <Path d="M15 12H3" {...pen} />
          <Path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" {...pen} />
        </>
      )}
      {name === 'exit' && (
        <>
          <Path d="M15 17l5-5-5-5" {...pen} />
          <Path d="M20 12H8" {...pen} />
          <Path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5" {...pen} />
        </>
      )}
    </Svg>
  );
}
