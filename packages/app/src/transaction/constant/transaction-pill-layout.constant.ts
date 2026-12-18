import { Platform } from 'react-native';

import { MOTION_LAYOUT } from '../../@generic/constant/motion.constant';

export const TRANSACTION_PILL_LAYOUT = Platform.OS === 'android' ? void 0 : MOTION_LAYOUT;
