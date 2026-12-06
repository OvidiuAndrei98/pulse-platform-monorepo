import { REMOTE_API_URL } from "./config.shared";
import { simulatorPreview } from "./simulatorPreview";
export { WEB_URL, PAGE_SIZE } from "./config.shared";
// Ordinary devices still call the configured API directly. The isolated test
// preview shares Expo's connection so it also works when LAN is unreachable.
export const API_URL = simulatorPreview?.apiURL ?? REMOTE_API_URL;
