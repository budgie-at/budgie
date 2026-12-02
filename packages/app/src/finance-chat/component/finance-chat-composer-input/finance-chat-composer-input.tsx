import { useLingui } from '@lingui/react/macro';
import { Composer } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { ComposerProps } from 'react-native-gifted-chat';

interface Props {
    readonly composerProps: ComposerProps;
    readonly onTyping: () => void;
}

const INPUT_CLASSNAME = 'text-primary max-h-[120px] min-h-[40px] rounded-[20px] bg-surface-disc px-[14px] py-[10px] text-[16px]';

export const FinanceChatComposerInput = ({ composerProps, onTyping }: Props) => {
    const { t } = useLingui();
    const inputStyle = useResolveClassNames(INPUT_CLASSNAME);
    const { color: placeholderTextColor } = useResolveClassNames('text-secondary-foreground');

    const handleChangeText = (text: string) => {
        composerProps.textInputProps?.onChangeText?.(text);
        onTyping();
    };

    const textInputProps = {
        ...composerProps.textInputProps,
        accessibilityLabel: t`Message`,
        maxFontSizeMultiplier: MAX_FONT_SIZE_MULTIPLIER,
        onChangeText: handleChangeText,
        placeholder: t`Ask about your money`,
        placeholderTextColor,
        style: inputStyle,
        testID: FinanceChatSelector.Composer.Input
    };

    return <Composer {...composerProps} textInputProps={textInputProps} />;
};
