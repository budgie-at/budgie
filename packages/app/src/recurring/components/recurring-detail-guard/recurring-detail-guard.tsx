import { useLingui } from '@lingui/react/macro';
import { Redirect, useIsFocused, useLocalSearchParams } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { FixedChromePage } from '../../../@generic/component/fixed-chrome-page/fixed-chrome-page';
import { HeaderBackButton } from '../../../@generic/component/header-back-button/header-back-button';
import { SearchablePageErrorState } from '../../../@generic/component/searchable-page-error-state/searchable-page-error-state';
import { IdParamInterface } from '../../../@generic/interface/id-param.interface';
import { useRecurringSeriesDetail } from '../../hook/use-recurring-series-detail.hook';

import type { RecurringSeriesDetailInterface } from '@budgie/recurring';
import type { ReactNode } from 'react';

interface Props {
    readonly children: (detail: RecurringSeriesDetailInterface) => ReactNode;
}

export const RecurringDetailGuard = ({ children }: Props) => {
    const { t } = useLingui();
    const isFocused = useIsFocused();
    const { id } = useLocalSearchParams<IdParamInterface>();
    const { detail, isNotFound, isFailed, retry } = useRecurringSeriesDetail(Number(id));

    if (isNotFound) {
        return isFocused ? <Redirect href="/" /> : null;
    }

    if (isFailed) {
        return (
            <FixedChromePage title={t`Recurring payment`} leading={<HeaderBackButton />}>
                <SearchablePageErrorState onRetry={retry} />
            </FixedChromePage>
        );
    }

    return isDefined(detail) ? children(detail) : null;
};
