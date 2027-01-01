import { CategorizeInboxLabelKindEnum, CategorizeInboxService } from '@budgie/categorization';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useNonSystemCategoriesQuery } from '../../../category/query/use-non-system-categories.query';
import { defaultInstrumentIdAtom } from '../../../settings/constants/settings-atoms.constant';
import { AnalyticsTransactionsModeEnum } from '../../../transaction/enum/analytics-transactions-mode.enum';
import { buildUncategorizedRouteParams } from '../../../transaction/utils/build-uncategorized-route-params.util';
import { useCategorizeInboxLabels } from '../../hook/use-categorize-inbox-labels.hook';
import { CategorizeInboxProvider } from '../categorize-inbox-provider/categorize-inbox-provider';

import type { AnalyticsTransactionsRouteParamsInterface } from '../../../transaction/interface/analytics-transactions-route-params.interface';
import type { CategorizeInboxStrategyInterface } from '../../interface/categorize-inbox-strategy.interface';
import type { CategorizeInboxAssignmentInterface } from '@budgie/categorization';
import type { ReactNode } from 'react';

interface Props {
    readonly params: AnalyticsTransactionsRouteParamsInterface;
    readonly children: ReactNode;
}

export const CategorizeInboxCategoryProvider = ({ params, children }: Props) => {
    const { t } = useLingui();
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const openCategorySelector = useOpenModal('/category-selector');
    const openTagsSelector = useOpenModal('/tags-selector');
    const { categories } = useNonSystemCategoriesQuery();
    const labelsById = useCategorizeInboxLabels(categories);

    const handlePickLabels: CategorizeInboxStrategyInterface['pickLabels'] = (description, _suggestedLabelIds, onPicked) => {
        openCategorySelector({ description }, (categoryId, wasOnTop) => {
            onPicked(isDefined(categoryId) ? [categoryId] : null, wasOnTop);
        });
    };

    const handlePickFollowUpTagIds = (
        assignment: Pick<CategorizeInboxAssignmentInterface, 'displayTitle' | 'rows'>,
        onPicked: (tagIds: number[] | null) => void
    ): void => {
        void appRuntime.runPromise(
            Effect.flatMap(CategorizeInboxService, categorizeInboxService =>
                categorizeInboxService.suggestFollowUpTagIds(assignment.rows, defaultInstrumentId)
            ).pipe(
                Effect.flatMap(suggestedTagIds =>
                    Effect.sync(() => {
                        openTagsSelector({ suggestedTagIds, description: assignment.displayTitle }, onPicked);
                    })
                )
            )
        );
    };

    const hasPeriod = isDefined(params.startDate) || isDefined(params.endDate);
    const emptyDescription = hasPeriod ? t`All payments in this period have a category.` : t`All your payments have a category.`;

    const strategy: CategorizeInboxStrategyInterface = {
        labelKind: CategorizeInboxLabelKindEnum.CATEGORY,
        labelsById,
        pickLabels: handlePickLabels,
        pickFollowUpTagIds: handlePickFollowUpTagIds,
        buildRuleActions: labelIds => ({ categoryId: labelIds.at(0) ?? null, tagIds: [] }),
        buildListRouteParams: filters => buildUncategorizedRouteParams(filters, AnalyticsTransactionsModeEnum.UNCATEGORIZED),
        pageTitle: t`Categorize`,
        emptyDescription,
        moreLabels: t`More categories`,
        chooseLabel: t`Choose category`,
        writeFailed: t`Could not categorize transactions`,
        doneThisSession: categorizedCount =>
            t({ message: plural(categorizedCount, { one: '# categorized this session', other: '# categorized this session' }) })
    };

    return (
        <CategorizeInboxProvider params={params} strategy={strategy}>
            {children}
        </CategorizeInboxProvider>
    );
};
