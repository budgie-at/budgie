import { ThemePresetEnum } from '@budgie/contracts';
import { msg } from '@lingui/core/macro';

import type { MessageDescriptor } from '@lingui/core';

export const THEME_PRESET_TITLE: Record<ThemePresetEnum, MessageDescriptor> = {
    [ThemePresetEnum.DEFAULT_SYSTEM]: msg`Default (System)`,
    [ThemePresetEnum.DEFAULT_LIGHT]: msg`Default Light`,
    [ThemePresetEnum.DEFAULT_DARK]: msg`Default Dark`,
    [ThemePresetEnum.SAND]: msg`Sand`,
    [ThemePresetEnum.MINT]: msg`Mint`,
    [ThemePresetEnum.MIDNIGHT]: msg`Midnight`,
    [ThemePresetEnum.GRAPHITE]: msg`Graphite`,
    [ThemePresetEnum.HIGH_CONTRAST]: msg`High contrast`,
    [ThemePresetEnum.MONO]: msg`Mono`
};
