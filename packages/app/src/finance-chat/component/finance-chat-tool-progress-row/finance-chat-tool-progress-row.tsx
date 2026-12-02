import { financeChatLiveToolAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { ActivityIndicator, Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FINANCE_CHAT_TOOL_PROGRESS } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatToolProgressRow = () => {
    const { t } = useLingui();
    const liveTool = useAtomValue(financeChatLiveToolAtom);

    if (!isDefined(liveTool)) {
        return null;
    }

    return (
        <View className="flex-row items-center gap-x-[8px] pt-[8px]" testID={FinanceChatSelector.ToolProgress}>
            <ActivityIndicator size="small" />
            <Text className="text-secondary-foreground text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t(FINANCE_CHAT_TOOL_PROGRESS[liveTool])}
            </Text>
        </View>
    );
};
