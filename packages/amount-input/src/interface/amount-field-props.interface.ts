import type { AmountFieldAlignType } from './amount-field-align.type';
import type { ReactNode } from 'react';
import type { ViewProps } from 'react-native';

export interface AmountFieldPropsInterface extends ViewProps {
    readonly fontSize: number;
    readonly minimumFontScale?: number;
    readonly align?: AmountFieldAlignType;
    readonly children: ReactNode;
}
