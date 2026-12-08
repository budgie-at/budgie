import { AiLanguageModelEnum, UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Icon } from '../../../@generic/component/icon/icon';
import { GROUPED_LIST_SUBTITLE_CLASSNAME } from '../../../@generic/constant/grouped-list-subtitle-class-name.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { RecommendedModelBadge } from '../../../ai/component/recommended-model-badge/recommended-model-badge';
import {
    AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON,
    AI_LANGUAGE_MODEL_NAME,
    AI_LANGUAGE_MODEL_UNAVAILABLE_REASON
} from '../../../ai/constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { OnboardingAiSelector } from '../onboarding-ai/onboarding-ai.selector';

interface Props {
    readonly model: AiLanguageModelEnum;
    readonly isSelected: boolean;
    readonly onSelect: (model: AiLanguageModelEnum) => void;
}

export const OnboardingAiModelRow = ({ model, isSelected, onSelect }: Props) => {
    const { t } = useLingui();
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const { isAvailable, isLanguageSupported, reason } = availability;

    const isApple = model === AiLanguageModelEnum.APPLE_FOUNDATION;
    const isDisabled = !isAiLanguageModelUsable(model, availability);
    const appleSubtitle = isLanguageSupported ? t`Built into this iPhone` : t(AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON);
    const unavailableSubtitle = isDefined(reason) ? t(AI_LANGUAGE_MODEL_UNAVAILABLE_REASON[reason]) : appleSubtitle;
    const appleRowSubtitle = isAvailable ? appleSubtitle : unavailableSubtitle;
    const subtitle = isApple ? appleRowSubtitle : t`Works on any phone`;
    const selectionClassName = isSelected ? 'rounded-3xl border border-positive-action/50' : 'rounded-3xl border border-transparent';
    const selectionStyle = useResolveClassNames(selectionClassName);
    const pressableProps = {
        style: selectionStyle,
        accessibilityRole: 'radio',
        accessibilityState: { checked: isSelected, disabled: isDisabled },
        disabled: isDisabled
    } as const;

    const handlePress = () => void onSelect(model);

    return (
        <GroupedListRow
            title={t(AI_LANGUAGE_MODEL_NAME[model])}
            subtitle={
                <View className="items-start gap-y-xxs">
                    <RecommendedModelBadge model={model} />
                    <Text className={cn('text-secondary-foreground', GROUPED_LIST_SUBTITLE_CLASSNAME)} maxFontSizeMultiplier={2}>
                        {subtitle}
                    </Text>
                </View>
            }
            right={
                <View className="size-5">
                    {isSelected ? <Icon icon={UserIconNameEnum.CircleCheck} size={20} className="text-positive-action" /> : null}
                </View>
            }
            pressableProps={pressableProps}
            onPress={handlePress}
            testID={OnboardingAiSelector.ModelRow(model)}
        />
    );
};
