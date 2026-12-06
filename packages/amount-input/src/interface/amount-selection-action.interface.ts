import type { AmountSelectionSourceEnum } from '../enum/amount-selection-source.enum';
import type { TextInputSelectionChangeEvent } from 'react-native';

export interface AmountSelectionActionInterface {
    readonly source: AmountSelectionSourceEnum;
    readonly selection: TextInputSelectionChangeEvent['nativeEvent']['selection'];
    readonly rawCaret?: number | null;
}
