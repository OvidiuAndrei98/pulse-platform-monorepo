import AsyncStorage from '@react-native-async-storage/async-storage';
import { createCheckoutPresentationStore } from '@packages/app-core/checkout/presentation';
import { REMOTE_API_URL } from '../config.shared';

// Non-sensitive metadata; Stripe capabilities remain in SecureStore.
export const resultPresentation = createCheckoutPresentationStore(AsyncStorage, REMOTE_API_URL);
