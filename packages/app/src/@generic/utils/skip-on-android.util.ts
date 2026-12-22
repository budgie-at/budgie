import { Platform } from 'react-native';

export const skipOnAndroid = <T>(animation: T): T | undefined => (Platform.OS === 'android' ? void 0 : animation);
