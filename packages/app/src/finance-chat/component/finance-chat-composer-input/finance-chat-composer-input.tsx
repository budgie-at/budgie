import { useLingui } from '@lingui/react/macro';
import { Composer } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import { cn } from '../../../@generic/utils/cn.util';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { ComposerProps } from 'react-native-gifted-chat';

interface Props {
    readonly composerProps: ComposerProps;
    readonly onTyping: () => void;
}

const INPUT_CLASSNAME = 'text-primary max-h-[120px] min-h-[40px] rounded-[20px] bg-surface-disc px-[14px] py-[10px] text-[16px]';

export const FinanceChatComposerInput = ({ composerProps, onTyping }: Props) => {
    const { t } = useLingui();
    const isReady = useFinanceChatReadiness() === FinanceChatReadinessEnum.READY;
    const inputStyle = useResolveClassNames(cn(INPUT_CLASSNAME, !isReady && 'opacity-40'));
    const { color: placeholderTextColor } = useResolveClassNames('text-secondary-foreground');

    const handleChangeText = (text: string) => {
        composerProps.textInputProps?.onChangeText?.(text);
        onTyping();
    };

    const textInputProps = {
        ...composerProps.textInputProps,
        accessibilityLabel: t`Message`,
        maxFontSizeMultiplier: FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER,
        onChangeText: handleChangeText,
        placeholder: t`Ask about your money`,
        textContentType: 'none' as const,
        autoComplete: 'off' as const,
        importantForAutofill: 'no' as const,
        placeholderTextColor,
        style: inputStyle,
        editable: isReady,
        accessibilityState: { disabled: !isReady },
        testID: isReady ? FinanceChatSelector.Composer.Input : FinanceChatSelector.Composer.InputDisabled
    };

    return <Composer {...composerProps} textInputProps={textInputProps} />;
};
