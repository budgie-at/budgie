import type { AmountFormatInterface } from './amount-format.interface';
import type { ComponentRef, Ref } from 'react';
import type { TextInput, TextInputProps } from 'react-native';

export interface AmountFieldInputPropsInterface extends Omit<TextInputProps, 'value' | 'onChangeText' | 'keyboardType'> {
    readonly value: number;
    readonly format: AmountFormatInterface;
    readonly onChangeValue: (value: number) => void;
    readonly groupWhileEditing?: boolean;
    readonly className?: string;
    readonly ref?: Ref<ComponentRef<typeof TextInput>>;
}
