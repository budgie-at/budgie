import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { CircularActionButton } from '../../../@generic/component/circular-action-button/circular-action-button';
import { useCreateActionContext } from '../../../@generic/context/create-action.context';
import { isAiEnabled } from '../../../@generic/utils/is-ai-enabled.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { CreateTransactionMenuSelector } from '../../../transaction/components/create-transaction-menu/create-transaction-menu.selector';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';

interface Props {
    readonly onClose: () => void;
}

export const AskBudgieMenuButton = ({ onClose }: Props) => {
    const { t } = useLingui();
    const { createAction } = useCreateActionContext();
    const isChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('financeChatModel');
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const isVisible = isAiEnabled() && isChatEnabled && isFinanceChatModelUsable(model, availability) && !isDefined(createAction);

    const handlePress = () => {
        onClose();
        router.push('/finance-chat');
    };

    if (!isVisible) {
        return null;
    }

    return (
        <CircularActionButton
            icon={UserIconNameEnum.MessageCircle}
            label={t`Ask Budgie`}
            onPress={handlePress}
            testID={CreateTransactionMenuSelector.ChatButton}
        />
    );
};
