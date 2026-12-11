import type { UiThemeEntityInterface } from './ui-theme-entity.interface';

export type UiThemeCreateEntityInterface = Pick<UiThemeEntityInterface, 'name' | 'basePresetKey' | 'mode' | 'palette'>;
