import { StyleSheet, TextInput } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { AmountFieldMeasure } from '../component/amount-field-measure';
import { useAmountFieldContext } from '../hooks/use-amount-field-context/use-amount-field-context.hook';
import { useAmountInput } from '../hooks/use-amount-input/use-amount-input.hook';

import type { AmountFieldInputPropsInterface } from '../interface/amount-field-input-props.interface';

const styles = StyleSheet.create({
    input: {
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        paddingHorizontal: 0,
        paddingVertical: 0
    },
    endInput: {
        flexGrow: 0,
        textAlign: 'right'
    }
});

export const AmountFieldInput = (props: AmountFieldInputPropsInterface) => {
    const {
        value,
        format,
        onChangeValue,
        groupWhileEditing,
        selectTextOnFocus,
        submitBehavior,
        onFocus,
        onBlur,
        onSelectionChange,
        placeholder = '',
        style,
        className,
        allowFontScaling,
        maxFontSizeMultiplier,
        ref,
        ...textInputProps
    } = props;
    const { fontSize, contentOpacity, align } = useAmountFieldContext();
    const amountInputProps = useAmountInput({
        value,
        format,
        onChangeValue,
        groupWhileEditing,
        selectTextOnFocus,
        submitBehavior,
        onFocus,
        onBlur,
        onSelectionChange
    });
    const typographyProps = {
        className,
        allowFontScaling,
        maxFontSizeMultiplier,
        style: [styles.input, align === 'end' && styles.endInput, style, { fontSize, opacity: contentOpacity }]
    };
    const measuredText = isNotEmptyString(amountInputProps.value) ? amountInputProps.value : placeholder;

    return (
        <>
            <TextInput {...textInputProps} {...amountInputProps} {...typographyProps} ref={ref} placeholder={placeholder} />
            <AmountFieldMeasure
                text={measuredText}
                scale={1}
                extraWidth={0}
                style={style}
                className={className}
                allowFontScaling={allowFontScaling}
                maxFontSizeMultiplier={maxFontSizeMultiplier}
            />
        </>
    );
};
