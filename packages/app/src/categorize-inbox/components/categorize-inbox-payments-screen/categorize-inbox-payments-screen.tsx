import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { useCategorizeInboxCluster } from '../../hook/use-categorize-inbox-cluster.hook';
import { CategorizeInboxNavTitle } from '../categorize-inbox-nav-title/categorize-inbox-nav-title';
import { CategorizeInboxPaymentsBar } from '../categorize-inbox-payments-bar/categorize-inbox-payments-bar';
import { CategorizeInboxPaymentsList } from '../categorize-inbox-payments-list/categorize-inbox-payments-list';
import { CategorizeInboxScreenChrome } from '../categorize-inbox-screen-chrome/categorize-inbox-screen-chrome';

interface Props {
    readonly clusterKey: string;
}

export const CategorizeInboxPaymentsScreen = ({ clusterKey }: Props) => {
    const { t } = useLingui();
    const cluster = useCategorizeInboxCluster(clusterKey);

    if (!isDefined(cluster)) {
        return null;
    }

    return (
        <GroupedSurface>
            <CategorizeInboxScreenChrome title={<CategorizeInboxNavTitle>{t`Choose payments`}</CategorizeInboxNavTitle>}>
                <CategorizeInboxPaymentsList cluster={cluster} />
                <CategorizeInboxPaymentsBar cluster={cluster} />
            </CategorizeInboxScreenChrome>
        </GroupedSurface>
    );
};
