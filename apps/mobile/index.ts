import { registerRootComponent } from 'expo';

// Zadania w tle (lokalizacja, geofence) muszą być zdefiniowane przed startem aplikacji.
import './src/monitoring/monitoringService';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
