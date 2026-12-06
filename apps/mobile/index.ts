import { registerRootComponent } from 'expo';
import { LogBox } from 'react-native';

// Ostrzeżenie z biblioteki (SafeAreaView z RN) — nie dotyczy działania, a zasłania dolny pasek w demo/nagraniu.
LogBox.ignoreLogs(['SafeAreaView has been deprecated', 'Unable to open the Phone app in the simulator']);

// Zadania w tle (lokalizacja, geofence) muszą być zdefiniowane przed startem aplikacji.
import './src/monitoring/monitoringService';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
