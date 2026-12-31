import { TransactionTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { StatsEmptyCard } from '../../../@generic/component/stats-empty-card/stats-empty-card';
import { TransactionsPageSelector } from '../../../app/(tabs)/transactions-page.selector';

interface Props {
    readonly isLoading: boolean;
    readonly hasFiltersSelected: boolean;
    readonly type?: TransactionTypeEnum | null;
}

export const StatisticsDrillDownEmptyState = ({ isLoading, hasFiltersSelected, type }: Props) => {
    const { t } = useLingui();

    const singleTypeTitle = type === TransactionTypeEnum.INCOME ? t`No income in this view` : t`No spending in this view`;
    const title = isDefined(type) ? singleTypeTitle : t`No matching transactions`;

    return (
        <LoadingContent isLoading={isLoading}>
            <StatsEmptyCard icon={UserIconNameEnum.Receipt} title={title} testID={TransactionsPageSelector.EmptyState}>
                {hasFiltersSelected ? (
                    <Text className="text-center text-sm text-secondary-foreground">
                        <Trans>Some transactions may be hidden by the account or amount filter.</Trans>
                    </Text>
                ) : null}
            </StatsEmptyCard>
        </LoadingContent>
    );
};
