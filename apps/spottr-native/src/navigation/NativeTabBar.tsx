import type { ComponentType, ReactNode } from 'react';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import type { TabIndicatorMotion } from './useTabIndicator';

type SelectTab = (name: string, gestureId?: number) => boolean | void;
type ControlledTabs = {
  state: Pick<BottomTabBarProps["state"], "routes" | "index">;
  insets: BottomTabBarProps["insets"];
  navigation?: never;
  onSelectTab: SelectTab;
};

export type NativeTabBarProps = (BottomTabBarProps | ControlledTabs) & {
  artwork?: readonly { testID: string; label: string; icon?: ReactNode }[];
  activeIndex?: number;
  onSelectTab?: SelectTab;
  indicatorMotion?: TabIndicatorMotion;
  /** A mounted but covered/hidden iOS navbar must not receive native gestures. */
  interactionEnabled?: boolean;
  darkenBackdrop?: boolean;
};

// Metro selects explicit .android / .web / .ios adapters. Keep the generic
// fallback available without probing for Liquid Glass here.
export const NativeTabBar: ComponentType<NativeTabBarProps> | null = null;
