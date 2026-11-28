import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { MetaPill } from '../../../@generic/component/meta-pill/meta-pill';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { financeChatRecommendedModelAtom } from '../../constant/finance-chat-recommended-model-atom.constant';

import type { FinanceChatModelEnum } from '@budgie/contracts';

interface Props {
    readonly model: FinanceChatModelEnum;
}

export const FinanceChatRecommendedBadge = ({ model }: Props) => {
    const { t } = useLingui();
    const recommendedModel = useAtomValue(financeChatRecommendedModelAtom);

    if (recommendedModel !== model) {
        return null;
    }

    return <MetaPill label={t`Recommended`} variant="positive" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER} />;
};
