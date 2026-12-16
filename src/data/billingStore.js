import Constants from 'expo-constants';
import { Platform } from 'react-native';

const extra = Constants.expoConfig?.extra;
const ios = Platform.OS === 'ios';
export const sdkKey = ios ? extra?.revenueCatApiKeyIos : extra?.revenueCatApiKeyAndroid;
export const testStore = sdkKey?.startsWith('test_') === true;
export const receiptStore = testStore ? 'TEST_STORE' : ios ? 'APP_STORE' : 'PLAY_STORE';

// The simulator and Apple use the same product IDs in one RevenueCat project.
// Keep simulated purchase history separate even when testing with the same login.
export function billingUser(id) {
  return testStore && id ? 'test_' + id : id;
}

export function billingPackages(offerings) {
  const offering = testStore ? offerings?.all?.gritos_test_store : offerings?.current;
  return offering?.availablePackages || [];
}
