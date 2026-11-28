import { useLingui } from '@lingui/react/macro';

import { FormsheetHeader } from '../../../@generic/component/formsheet-header/formsheet-header';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAppleModelCard } from '../finance-chat-apple-model-card/finance-chat-apple-model-card';
import { FinanceChatLiteModelCard } from '../finance-chat-lite-model-card/finance-chat-lite-model-card';

export const FinanceChatModelSheetContent = () => {
    const { t } = useLingui();

    return (
        <ScrollableSheetCard
            header={<FormsheetHeader size="md" title={t`Chat model`} description={t`Both run privately on your phone.`} />}
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="gap-y-lg px-3xl pb-3xl"
            testID={FinanceChatSelector.ModelSheet}
        >
            <FinanceChatAppleModelCard />
            <FinanceChatLiteModelCard />
        </ScrollableSheetCard>
    );
};
