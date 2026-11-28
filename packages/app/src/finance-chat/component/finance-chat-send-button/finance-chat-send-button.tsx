import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';

interface Props {
    readonly isDisabled: boolean;
    readonly onPress: () => void;
}

export const FinanceChatSendButton = ({ isDisabled, onPress }: Props) => {
    const { t } = useLingui();

    return (
        <FinanceChatCircleButton
            icon={UserIconNameEnum.ArrowUp}
            label={t`Send`}
            onPress={onPress}
            isFilled
            isDisabled={isDisabled}
            testID={FinanceChatSelector.Composer.Send}
        />
    );
};
