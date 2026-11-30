import { logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { AiFeaturesPageSelector } from '../../../app/(tabs)/settings/ai-features-page.selector';
import { financeChatRecommendedModelAtom } from '../../../finance-chat/constant/finance-chat-recommended-model-atom.constant';
import { SettingSwitch } from '../../../settings/components/setting-switch/setting-switch';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { enableAiChatMutation, updateAiFeatureMutation } from '../../../settings/mutation/update-settings.mutation';

import type { AiFeatureToggleKey } from '../../type/ai-feature-toggle-key.type';
import type { UserIconNameEnum } from '@budgie/contracts';

interface Props {
    readonly settingKey: AiFeatureToggleKey;
    readonly title: string;
    readonly description: string;
    readonly icon: UserIconNameEnum;
}

export const AiFeatureToggle = ({ settingKey, title, description, icon }: Props) => {
    const { t } = useLingui();
    const isFeatureEnabled = useSetting(settingKey);
    const recommendedModel = useAtomValue(financeChatRecommendedModelAtom);

    const handleValueChange = (next: boolean) => {
        const mutation =
            settingKey === 'isAiChatEnabled' && next ? enableAiChatMutation(recommendedModel) : updateAiFeatureMutation(settingKey, next);

        appRuntime.runFork(logAndContinue(mutation.pipe(toastOnFailure(t`Could not update AI feature`))));
    };

    const switchSlot = (
        <SettingSwitch
            value={isFeatureEnabled}
            onValueChange={handleValueChange}
            testID={AiFeaturesPageSelector.FeatureSwitch(settingKey)}
            stateOnTestID={AiFeaturesPageSelector.FeatureSwitchStateOn(settingKey)}
            stateOffTestID={AiFeaturesPageSelector.FeatureSwitchStateOff(settingKey)}
        />
    );

    return <GroupedListRow title={title} subtitle={description} left={<GroupedListIcon icon={icon} />} right={switchSlot} />;
};
