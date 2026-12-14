import { registerRootComponent } from 'expo';
import './src/utils/locationTask'; // register background location task before app mounts

import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import App from './App';
import ErrorBoundary from './src/components/ErrorBoundary';

function Root() {
  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <App />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

registerRootComponent(Root);
