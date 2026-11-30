import { AiLanguageModelEnum, UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Icon } from '../../../@generic/component/icon/icon';
import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { AI_MODEL_FILES } from '../../../ai/constant/ai-model-files.constant';
import { AiSubsystemNameEnum } from '../../../ai/enum/ai-subsystem-name.enum';
import { FinanceChatRecommendedBadge } from '../../../finance-chat/component/finance-chat-recommended-badge/finance-chat-recommended-badge';
import { financeChatAppleAvailabilityAtom } from '../../../finance-chat/constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_MODEL_NAME, FINANCE_CHAT_UNAVAILABLE_REASON } from '../../../finance-chat/constant/finance-chat-text.constant';
import { isFinanceChatModelUsable } from '../../../finance-chat/utils/is-finance-chat-model-usable.util';
import { OnboardingAiSelector } from '../onboarding-ai/onboarding-ai.selector';

interface Props {
    readonly model: AiLanguageModelEnum;
    readonly isSelected: boolean;
    readonly onSelect: (model: AiLanguageModelEnum) => void;
}

export const OnboardingAiModelRow = ({ model, isSelected, onSelect }: Props) => {
    const { t } = useLingui();
    const formatGigabytes = useFormatGigabytes();
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const { isAvailable, isLanguageSupported, reason } = availability;

    const isApple = model === AiLanguageModelEnum.APPLE_FOUNDATION;
    const isDisabled = !isFinanceChatModelUsable(model, availability);
    const liteSize = formatGigabytes(AI_MODEL_FILES[AiSubsystemNameEnum.CHAT].estimatedBytes);
    const appleSubtitle = isLanguageSupported ? t`Built into this iPhone` : t`Doesn’t support the current language`;
    const unavailableSubtitle = isDefined(reason) ? t(FINANCE_CHAT_UNAVAILABLE_REASON[reason]) : appleSubtitle;
    const appleRowSubtitle = isAvailable ? appleSubtitle : unavailableSubtitle;
    const subtitle = isApple ? appleRowSubtitle : t`Works on any iPhone · ${liteSize} GB more to download`;
    const pressableProps = {
        accessibilityRole: 'radio',
        accessibilityState: { checked: isSelected, disabled: isDisabled },
        disabled: isDisabled
    } as const;

    const handlePress = () => void onSelect(model);

    return (
        <GroupedListRow
            title={t(FINANCE_CHAT_MODEL_NAME[model])}
            subtitle={subtitle}
            right={
                <View className="flex-row items-center gap-x-md">
                    <FinanceChatRecommendedBadge model={model} />
                    <View className="size-5">
                        {isSelected ? <Icon icon={UserIconNameEnum.CircleCheck} size={20} className="text-primary" /> : null}
                    </View>
                </View>
            }
            pressableProps={pressableProps}
            onPress={handlePress}
            testID={OnboardingAiSelector.ModelRow(model)}
        />
    );
};
