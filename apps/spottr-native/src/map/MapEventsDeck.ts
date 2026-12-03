import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import type { ComponentType } from 'react';
import type { MapCarouselProps } from './mapCarouselVisuals';

// Keep the isolated renderer out of other builds and never mount the Worklets
// carousel on the affected host. The map and the rest of Discover are unchanged.
export const MapEventsCarousel: ComponentType<MapCarouselProps> = Platform.OS === 'ios' && isRunningInExpoGo()
  ? require('./MapEventsCarouselExpoIOS').MapEventsCarouselExpoIOS
  : require('./MapEventsCarousel').MapEventsCarousel;
