import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { EmptyState } from '../../../@generic/component/empty-state/empty-state';

interface Props {
    readonly children: ReactNode;
}

const CONTENT_CONTAINER_STYLE = { flexGrow: 1 };

export const VoiceReviewEmptyState = ({ children }: Props) => {
    const { t } = useLingui();

    return (
        <ScrollView className="flex-1" contentContainerStyle={CONTENT_CONTAINER_STYLE}>
            <View className="grow justify-center px-3xl py-xl">
                <EmptyState circleIcon={UserIconNameEnum.Mic} title={t`No items to save`} description={t`Tap re-record to try again`} />
                {children}
            </View>
        </ScrollView>
    );
};
