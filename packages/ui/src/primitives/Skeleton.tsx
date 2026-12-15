import { View, type ViewProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export interface SkeletonProps extends ViewProps {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
}

/** Muted placeholder block for loading states (reduced-motion safe — no animation). */
export function Skeleton({ width = '100%', height = 16, radius, style, ...props }: SkeletonProps) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="none"
      style={[{ width, height, borderRadius: radius ?? t.radii.sm, backgroundColor: t.colors.surfaceAlt }, style]}
      {...props}
    />
  );
}
