import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSourceLine } from '../finance-chat-source-line/finance-chat-source-line';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly sources: readonly FinanceChatSourceInterface[];
}

export const FinanceChatSourcesLine = ({ sources }: Props) => {
    const { t } = useLingui();
    const isProtected = useIsAmountProtected();

    if (isProtected) {
        return (
            <Text
                className="text-secondary-foreground text-[13px]"
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                testID={FinanceChatSelector.Sources}
            >
                {PROTECTED_CAPTION_PLACEHOLDER}
            </Text>
        );
    }

    return (
        <View className="gap-y-[2px]" testID={FinanceChatSelector.Sources}>
            <Text className="text-secondary-foreground text-[13px] font-medium" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t`Based on`}
            </Text>
            {sources.map(source => (
                <FinanceChatSourceLine key={`${source.tool}-${source.resolvedPeriod}-${source.resolvedNames.join(',')}`} source={source} />
            ))}
        </View>
    );
};
