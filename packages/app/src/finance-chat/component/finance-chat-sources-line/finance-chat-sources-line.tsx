import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSourceLine } from '../finance-chat-source-line/finance-chat-source-line';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly sources: readonly FinanceChatSourceInterface[];
}

export const FinanceChatSourcesLine = ({ sources }: Props) => {
    const isProtected = useIsAmountProtected();

    if (isProtected) {
        return null;
    }

    return (
        <View className="mt-[12px] gap-y-[2px] border-t-hairline border-surface-separator pt-[8px]" testID={FinanceChatSelector.Sources}>
            <Text
                className="text-secondary-foreground text-[13px] font-medium leading-[18px]"
                maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
            >
                <Trans>Based on</Trans>
            </Text>
            {sources.map(source => (
                <FinanceChatSourceLine key={[source.tool, source.resolvedPeriod, ...source.resolvedNames].join('|')} source={source} />
            ))}
        </View>
    );
};
