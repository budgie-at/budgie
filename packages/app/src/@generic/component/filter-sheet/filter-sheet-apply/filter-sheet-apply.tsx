import { View } from 'react-native';

import { EmptyFn } from '@rnw-community/shared';

import { EntityFormSubmitButton } from '../../entity-form-submit-button/entity-form-submit-button';

interface Props {
    readonly onApply: EmptyFn;
    readonly label: string;
    readonly testID?: string;
}

export const FilterSheetApply = ({ onApply, label, testID }: Props) => (
    <View className="grow">
        <EntityFormSubmitButton label={label} isReady onPress={onApply} testID={testID} />
    </View>
);
