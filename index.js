/**
 * @format
 */
import { install } from 'react-native-quick-crypto';
import { AppRegistry } from 'react-native';
import App from './App';
import ProcessTextApp from './src/ui/screens/ProcessTextApp';
import { name as appName } from './app.json';

// Cài polyfill global.Buffer/global.crypto của react-native-quick-crypto trước khi app chạy.
install();

AppRegistry.registerComponent(appName, () => App);
// Component cho Activity PROCESS_TEXT (menu bôi đen văn bản).
AppRegistry.registerComponent('HoSoYDucProcessText', () => ProcessTextApp);
