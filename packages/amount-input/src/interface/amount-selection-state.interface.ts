import type { TextInputSelectionChangeEvent } from 'react-native';

export interface AmountSelectionStateInterface {
    readonly controlledSelection: TextInputSelectionChangeEvent['nativeEvent']['selection'] | null;
    readonly rawCaret: number | null;
}
