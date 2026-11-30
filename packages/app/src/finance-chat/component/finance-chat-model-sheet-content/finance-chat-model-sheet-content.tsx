import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { isFinanceChatAppleOffered } from '../../utils/is-finance-chat-apple-offered.util';
import { FinanceChatAppleModelCard } from '../finance-chat-apple-model-card/finance-chat-apple-model-card';
import { FinanceChatLiteModelCard } from '../finance-chat-lite-model-card/finance-chat-lite-model-card';
import { FinanceChatModelSheetHeader } from '../finance-chat-model-sheet-header/finance-chat-model-sheet-header';

export const FinanceChatModelSheetContent = () => {
    const appleAvailability = useAtomValue(financeChatAppleAvailabilityAtom);
    const isAppleOffered = isFinanceChatAppleOffered(appleAvailability);

    return (
        <ScrollableSheetCard
            header={<FinanceChatModelSheetHeader />}
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="gap-y-lg px-3xl pb-3xl"
            testID={FinanceChatSelector.ModelSheet}
        >
            <Text className="text-secondary-foreground text-[14px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Used for Ask Budgie, voice notes and translations.</Trans>
            </Text>
            {isAppleOffered ? <FinanceChatAppleModelCard /> : null}
            <FinanceChatLiteModelCard />
        </ScrollableSheetCard>
    );
};
