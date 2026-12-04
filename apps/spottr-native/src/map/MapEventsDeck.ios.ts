// Keep this gesture and animation path off the Worklets runtime on iOS,
// including standalone builds. Metro selects this entry for the carousel only.
export { MapEventsCarouselIOS as MapEventsCarousel } from './MapEventsCarouselIOS';
