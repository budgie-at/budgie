import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { IS_VIEW_COLLAPSABLE } from '../../constant/is-view-collapsable.constant';
import { ContactSelectorSelector } from '../contact-selector/contact-selector.selector';
import { EmptyState } from '../empty-state/empty-state';
import { LoadingContent } from '../loading-content/loading-content';

import type { ReactNode } from 'react';

interface Props {
    readonly isLoading: boolean;
    readonly title: string;
    readonly description: string;
    readonly icon: UserIconNameEnum;
    readonly children?: ReactNode;
}

export const ContactSelectorState = ({ isLoading, title, description, icon, children }: Props) => {
    const { t } = useLingui();

    const accessibilityState = { busy: isLoading };

    return (
        <View testID={ContactSelectorSelector.State}>
            <View
                collapsable={IS_VIEW_COLLAPSABLE}
                accessible={isLoading}
                accessibilityLabel={t`Contacts`}
                accessibilityState={accessibilityState}
            >
                <LoadingContent isLoading={isLoading}>
                    <EmptyState circleIcon={icon} title={title} description={description} />
                </LoadingContent>
            </View>
            {children}
        </View>
    );
};
