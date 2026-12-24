import { type ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { elevate } from '../theme/elevation';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { Text } from '../primitives/Text';
import { Icon } from '../icons/Icon';
import { isIconName } from '../icons/iconRegistry';

export interface NavItem {
  key: string;
  label: string;
  icon: string;
  /** Shown in the tablet/desktop rail only; the phone bar has no room for it. */
  railOnly?: boolean;
}

/** Raised center action (the 2.1 bottom-nav FAB) — a primary create/capture entry point. */
export interface NavCenterAction {
  icon: string;
  label: string;
  onPress: () => void;
}

export interface NavShellProps {
  items: NavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  centerAction?: NavCenterAction;
  children: ReactNode;
}

/**
 * One UI, three shapes (H-01 / D-05):
 *  - phone   → bottom tab bar
 *  - tablet  → icon rail
 *  - desktop → rail with labels
 * Registry-driven: `items` come from the module registry (packages/core) in P5.
 */
export function NavShell({ items, activeKey, onSelect, centerAction, children }: NavShellProps) {
  const t = useTheme();
  const { isTabletUp, isDesktop } = useBreakpoint();
  const insets = useSafeAreaInsets();
  const tabs = items.filter((it) => !it.railOnly);
  const mid = Math.ceil(tabs.length / 2);

  if (isTabletUp) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: t.colors.background }}>
        <View
          accessibilityRole="tablist"
          style={{
            width: isDesktop ? 220 : 80,
            paddingTop: insets.top + t.spacing.md,
            paddingHorizontal: t.spacing.sm,
            gap: t.spacing.xs,
            backgroundColor: t.colors.surface,
            borderRightWidth: 1,
            borderRightColor: t.colors.border,
          }}
        >
          {items.map((it) => (
            <NavButton key={it.key} item={it} active={it.key === activeKey} expanded={isDesktop} orientation="rail" onPress={() => onSelect(it.key)} />
          ))}
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }}>
      <View style={{ flex: 1 }}>{children}</View>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          paddingBottom: insets.bottom,
          backgroundColor: t.colors.surface,
          borderTopWidth: 1,
          borderTopColor: t.colors.border,
        }}
      >
        {(centerAction ? tabs.slice(0, mid) : tabs).map((it) => (
          <NavButton key={it.key} item={it} active={it.key === activeKey} expanded orientation="tab" onPress={() => onSelect(it.key)} />
        ))}
        {centerAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={centerAction.label}
            onPress={centerAction.onPress}
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              marginTop: -18,
              marginHorizontal: t.spacing.xs,
              backgroundColor: t.colors.primary,
              borderWidth: 4,
              borderColor: t.colors.surface,
              alignItems: 'center',
              justifyContent: 'center',
              ...elevate({ shadowColor: t.colors.primary, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 6 }),
            }}
          >
            {isIconName(centerAction.icon) ? (
              <Icon name={centerAction.icon} size={26} tint={t.colors.primaryText} />
            ) : (
              <Text style={{ fontSize: 24, color: t.colors.primaryText }}>{centerAction.icon}</Text>
            )}
          </Pressable>
        ) : null}
        {centerAction
          ? tabs.slice(mid).map((it) => (
              <NavButton key={it.key} item={it} active={it.key === activeKey} expanded orientation="tab" onPress={() => onSelect(it.key)} />
            ))
          : null}
      </View>
    </View>
  );
}

function NavButton({
  item,
  active,
  expanded,
  orientation,
  onPress,
}: {
  item: NavItem;
  active: boolean;
  expanded: boolean;
  orientation: 'tab' | 'rail';
  onPress: () => void;
}) {
  const t = useTheme();
  const colorToken = active ? 'primary' : 'textSecondary';
  const color = t.colors[colorToken];
  const isTab = orientation === 'tab';
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={item.label}
      onPress={onPress}
      style={{
        minHeight: t.touchTarget.min,
        flex: isTab ? 1 : undefined,
        flexDirection: isTab ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: isTab ? 'center' : 'flex-start',
        gap: isTab ? 2 : t.spacing.sm,
        paddingVertical: t.spacing.sm,
        paddingHorizontal: isTab ? t.spacing.xs : t.spacing.sm,
        borderRadius: isTab ? 0 : t.radii.md,
        backgroundColor: active && !isTab ? t.colors.surfaceAlt : 'transparent',
      }}
    >
      {isIconName(item.icon) ? (
        <Icon name={item.icon} size={22} color={colorToken} />
      ) : (
        <Text style={{ fontSize: 20, color }}>{item.icon}</Text>
      )}
      {expanded ? (
        <Text variant="caption" style={{ color, fontWeight: active ? t.fontWeights.semibold : t.fontWeights.regular }}>
          {item.label}
        </Text>
      ) : null}
    </Pressable>
  );
}
