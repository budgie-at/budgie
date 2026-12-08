import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { MetaPill } from '../../../@generic/component/meta-pill/meta-pill';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { appleIntelligenceAvailabilityAtom } from '../../constant/apple-intelligence-availability-atom.constant';
import { recommendedAiLanguageModelAtom } from '../../constant/recommended-ai-language-model-atom.constant';
import { isAiLanguageModelUsable } from '../../utils/is-ai-language-model-usable.util';

interface Props {
    readonly model: AiLanguageModelEnum;
}

export const RecommendedModelBadge = ({ model }: Props) => {
    const { t } = useLingui();
    const recommendedModel = useAtomValue(recommendedAiLanguageModelAtom);
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const isChoiceOpen = isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, availability);

    if (!isChoiceOpen || recommendedModel !== model) {
        return null;
    }

    return <MetaPill label={t`Recommended`} variant="positive" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER} />;
};
