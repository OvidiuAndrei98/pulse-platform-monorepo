import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

// Local, opt-in and off in ordinary Expo/production sessions. "flat" is a
// diagnostic control: same gestures/layout without either native glass view.
const mode = process.env.EXPO_PUBLIC_MAP_TRANSITION_DIAGNOSTICS;
export const traceMapTransitions = mode === '1' || mode === 'flat';
export const traceFlatMapSurface = mode === 'flat';
let instance = 0;

export function nextMapTraceInstance() {
  return traceMapTransitions ? ++instance : 0;
}

export function mapTraceEnvironment() {
  return {
    os: Platform.Version,
    hostVersion: Application.nativeApplicationVersion,
    hostBuild: Application.nativeBuildVersion,
    expo: Constants.expoConfig?.sdkVersion,
    environment: Constants.executionEnvironment,
    flat: traceFlatMapSurface,
  };
}

export function writeMapTrace(instanceId: number, phase: string, values: object = {}) {
  if (traceMapTransitions) console.info('[map-transition]', JSON.stringify({ at: new Date().toISOString(), instanceId, phase, ...values }));
}
