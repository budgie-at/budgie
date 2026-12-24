import { useLingui } from '@lingui/react/macro';
import { Composer } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import { cn } from '../../../@generic/utils/cn.util';
import { AI_LANGUAGE_MODEL_NAME } from '../../../ai/constant/ai-language-model-text.constant';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_DOWNLOAD_READINESS } from '../../constant/finance-chat-download-readiness.constant';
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
    const readiness = useFinanceChatReadiness();
    const model = useSetting('aiLanguageModel');
    const modelName = t(AI_LANGUAGE_MODEL_NAME[model]);
    const isEditable = !FINANCE_CHAT_DOWNLOAD_READINESS.has(readiness);
    const placeholder = readiness === FinanceChatReadinessEnum.MODEL_LOADING ? t`Getting ${modelName} ready…` : t`Ask about your money`;
    const inputStyle = useResolveClassNames(cn(INPUT_CLASSNAME, !isEditable && 'opacity-40'));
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
        placeholder,
        textContentType: 'none' as const,
        autoComplete: 'off' as const,
        importantForAutofill: 'no' as const,
        placeholderTextColor,
        style: inputStyle,
        editable: isEditable,
        accessibilityState: { disabled: !isEditable },
        testID: isEditable ? FinanceChatSelector.Composer.Input : FinanceChatSelector.Composer.InputDisabled
    };

    return <Composer {...composerProps} textInputProps={textInputProps} />;
};
