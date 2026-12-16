import 'dotenv/config';

// Expo extra is public. Never copy a RevenueCat server secret into the app.
function publicStoreKey(key, prefix) {
  if (!key) return undefined;
  if (key.startsWith(prefix) || key.startsWith('test_')) return key;
  throw Error('Use a public RevenueCat SDK key for the selected store.');
}
const iosKey = publicStoreKey(process.env.REVENUECAT_IOS_KEY, 'appl_');
if (process.env.EAS_BUILD_PROFILE === 'production' && process.env.EAS_BUILD_PLATFORM === 'ios' && !iosKey?.startsWith('appl_')) {
  throw Error('The production iOS build requires a RevenueCat Apple SDK key.');
}

export default {
  expo: {
    name: 'GritOS',
    slug: 'spartan-fitness',
    scheme: 'gritos',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/app-icon.png',
    userInterfaceStyle: 'dark',
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#0A0A0A',
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.gritos.app',
      infoPlist: {
        NSLocationAlwaysAndWhenInUseUsageDescription:
          'GritOS tracks your runs and workouts with GPS to measure distance, pace, and route - even when the app is in the background.',
        NSLocationWhenInUseUsageDescription:
          'GritOS uses GPS to track your runs and measure distance and pace.',
        NSMotionUsageDescription:
          'GritOS uses motion data to track your workouts and improve accuracy.',
        UIBackgroundModes: ['location'],
        BGTaskSchedulerPermittedIdentifiers: ['com.gritos.app.refresh'],
      },
      config: {
        usesNonExemptEncryption: false,
      },
    },
    android: {
      adaptiveIcon: {
        backgroundColor: '#0A0A0A',
        foregroundImage: './assets/android-icon-foreground.png',
      },
      package: 'com.gritos.app',
      versionCode: 1,
      permissions: [
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'ACCESS_BACKGROUND_LOCATION',
        'FOREGROUND_SERVICE',
        'WAKE_LOCK',
      ],
    },
    plugins: [
      [
        'expo-location',
        {
          locationAlwaysAndWhenInUsePermission:
            'GritOS tracks your runs with GPS to measure distance and pace.',
          isIosBackgroundLocationEnabled: true,
          isAndroidBackgroundLocationEnabled: true,
        },
      ],
      'expo-sqlite',
      'expo-asset',
      '@react-native-community/datetimepicker',
      ['expo-audio', { microphonePermission: false, recordAudioAndroid: false, enableBackgroundPlayback: false }],
      ['expo-notifications', {
        sounds: [
          './assets/sounds/HardInterval.m4a',
          './assets/sounds/RecoveryJog.m4a',
          './assets/sounds/EasyPace.m4a',
          './assets/sounds/warmup.m4a',
          './assets/sounds/cooldown.m4a',
          './assets/sounds/RunComplete.m4a',
        ],
      }],
    ],
    extra: {
      eas: {
        projectId: 'a798bcee-131b-4777-bca1-b4be26db20ab',
      },
      supabaseUrl: process.env.PROJECT_URL,
      supabaseAnonKey: process.env.ANON_KEY,
      revenueCatApiKeyIos: iosKey,
      revenueCatApiKeyAndroid: publicStoreKey(process.env.REVENUECAT_ANDROID_KEY, 'goog_'),
    },
  },
};
