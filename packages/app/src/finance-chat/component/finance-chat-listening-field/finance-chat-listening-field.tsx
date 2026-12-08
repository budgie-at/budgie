import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

interface Props {
    readonly isTranscribing: boolean;
}

export const FinanceChatListeningField = ({ isTranscribing }: Props) => (
    <View
        className="min-h-[40px] flex-1 flex-row items-center gap-x-[8px] rounded-[20px] bg-surface-disc px-[14px] py-[10px]"
        accessibilityLiveRegion="polite"
        testID={FinanceChatSelector.Composer.Listening}
    >
        <Icon icon={UserIconNameEnum.AudioLines} className="text-primary" size={18} />
        <Text className="text-primary flex-1 text-[16px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
            {isTranscribing ? <Trans>Writing down your question…</Trans> : <Trans>Listening… ask your question</Trans>}
        </Text>
    </View>
);
