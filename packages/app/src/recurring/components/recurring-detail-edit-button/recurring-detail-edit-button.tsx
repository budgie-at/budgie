import { useLingui } from '@lingui/react/macro';
import { useRouter } from 'expo-router';

import { HeaderTextAction } from '../../../@generic/component/header-text-action/header-text-action';
import { RecurringDetailSelector } from '../recurring-detail-content/recurring-detail.selector';

interface Props {
    readonly seriesId: number;
}

export const RecurringDetailEditButton = ({ seriesId }: Props) => {
    const { t } = useLingui();
    const router = useRouter();

    const handleEdit = () => void router.push({ pathname: '/recurring/[id]/edit', params: { id: String(seriesId) } });

    return <HeaderTextAction label={t`Edit`} onPress={handleEdit} testID={RecurringDetailSelector.EditButton} />;
};
