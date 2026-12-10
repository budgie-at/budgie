import type { ThemeScaleKeyType } from '../type/theme-scale-key.type';
import type { MessageDescriptor } from '@lingui/core';

export interface ThemeScaleSliderConfigInterface {
    readonly key: ThemeScaleKeyType;
    readonly title: MessageDescriptor;
    readonly lowCaption: MessageDescriptor;
    readonly highCaption: MessageDescriptor;
    readonly minimum: number;
    readonly maximum: number;
    readonly step: number;
}
