import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { EmptyState } from '../../../@generic/component/empty-state/empty-state';
import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';

interface Props {
    readonly onRetry: () => void;
}

export const TransactionPickerFailure = ({ onRetry }: Props) => {
    const { t } = useLingui();

    return (
        <View className="pb-3xl">
            <EmptyState
                circleIcon={UserIconNameEnum.TriangleAlert}
                title={t`Couldn’t load this list`}
                description={t`Your data is safe. Reading it failed this time.`}
            />
            <EntityFormSubmitButton label={t`Try again`} isReady onPress={onRetry} />
        </View>
    );
};
