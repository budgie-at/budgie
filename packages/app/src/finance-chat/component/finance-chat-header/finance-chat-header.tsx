import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { ScreenChromeHeader } from '@rnw-community/react-native-screen-chrome';

import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatModelPill } from '../finance-chat-model-pill/finance-chat-model-pill';
import { FinanceChatNewChatButton } from '../finance-chat-new-chat-button/finance-chat-new-chat-button';

export const FinanceChatHeader = () => {
    const style = useResolveClassNames('bg-surface');

    const handleBack = () => {
        goBackOrReplace('/');
    };

    return (
        <ScreenChromeHeader inFlow style={style}>
            <GoBackButton onPress={handleBack} />
            <Text
                className="text-primary min-w-0 flex-1 px-md text-[17px] font-semibold"
                accessibilityRole="header"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                testID={FinanceChatSelector.Header}
            >
                <Trans>Ask Budgie</Trans>
            </Text>
            <FinanceChatModelPill />
            <FinanceChatNewChatButton />
        </ScreenChromeHeader>
    );
};
