import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FINANCE_CHAT_MODEL_NAME } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { AiLanguageModelEnum } from '@budgie/contracts';

interface Props {
    readonly model: AiLanguageModelEnum;
}

export const FinanceChatModelSwitchRow = ({ model }: Props) => {
    const { t } = useLingui();
    const modelName = t(FINANCE_CHAT_MODEL_NAME[model]);

    return (
        <View className="items-center px-5xl py-[6px]" testID={FinanceChatSelector.ModelSwitchRow}>
            <Text className="text-secondary-foreground text-center text-[13px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Now using {modelName}</Trans>
            </Text>
        </View>
    );
};
