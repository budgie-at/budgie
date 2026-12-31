import { Trans, useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';

export const FinanceChatModelSheetHeader = () => {
    const { t } = useLingui();

    return (
        <>
            <SheetTitleRow title={t`AI model`} />
            <Text
                className="text-secondary-foreground text-center text-[14px] leading-[19px]"
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            >
                <Trans>Used for Ask Budgie, voice notes and translations.</Trans>
            </Text>
        </>
    );
};
