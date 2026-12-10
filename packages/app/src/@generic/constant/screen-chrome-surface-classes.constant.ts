import { Platform } from 'react-native';

import { ColorSchemaEnum } from '../../theme/enum/color-schema.enum';

const IS_ANDROID = Platform.OS === 'android';

export const SCREEN_CHROME_SURFACE_CLASSES = IS_ANDROID
    ? {
          [ColorSchemaEnum.Light]: { solid: 'bg-surface/94', wash: 'bg-surface/94' },
          [ColorSchemaEnum.Dark]: { solid: 'bg-surface/92', wash: 'bg-surface/92' }
      }
    : {
          [ColorSchemaEnum.Light]: { solid: 'bg-surface/45', wash: 'bg-surface/5' },
          [ColorSchemaEnum.Dark]: { solid: 'bg-surface/30', wash: 'bg-surface/5' }
      };
