import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';

import type { UserIconType } from '@budgie/contracts';

interface Props {
    readonly testID: string;
    readonly icon: UserIconType;
    readonly title: string;
    readonly subtitle: string;
    readonly onPress: () => void;
}

export const OnboardingImportRow = ({ testID, icon, title, subtitle, onPress }: Props) => (
    <GroupedListRow
        testID={testID}
        left={<GroupedListIcon icon={icon} iconClassName="text-secondary-foreground" />}
        title={title}
        subtitle={subtitle}
        onPress={onPress}
    />
);
