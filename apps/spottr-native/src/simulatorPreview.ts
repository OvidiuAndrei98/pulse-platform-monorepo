// Default for non-Metro tools/tests. Native and browser preview supply their
// own runtime host; no public tunnel hostname is hardcoded into the bundle.
import type { SimulatorPreview } from './simulatorPreviewModel';
export const simulatorPreview: SimulatorPreview | undefined = undefined;
