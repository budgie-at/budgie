import type { TextInputSelectionChangeEvent } from 'react-native';

export const removeSelectedText = (text: string, selection: TextInputSelectionChangeEvent['nativeEvent']['selection']): string =>
    `${text.slice(0, selection.start)}${text.slice(selection.end)}`;
