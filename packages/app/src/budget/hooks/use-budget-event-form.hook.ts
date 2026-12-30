import { BudgetService } from '@budgie/budget';
import { convertFromMicroUnits } from '@budgie/contracts';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { router } from 'expo-router';
import { useForm } from 'react-hook-form';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { isViewOnlyRow } from '../../@generic/utils/is-view-only-row.util';
import { useScreenFlight } from '../../@generic/hook/use-screen-flight.hook';
import { confirmAlert } from '../../@generic/utils/confirm-alert/confirm-alert.util';
import { goBackOrReplace } from '../../@generic/utils/go-back-or-replace.util';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { BudgetEventFormSchema, BudgetEventFormValues } from '../constant/budget-event-form-schema.constant';
import { useGetBudgetCategoryLimitsQuery } from '../query/use-get-budget-category-limits.query';
import { useGetEventBudgetQuery } from '../query/use-get-event-budget.query';
import { buildBudgetEventPayload } from '../utils/build-budget-event-payload.util';

import { useBudgetEventDefaultValues } from './use-budget-event-default-values.hook';

import type { UseBudgetEventFormOptionsInterface } from '../interface/use-budget-event-form-options.interface';
import type { BudgetCategoryLimitEntityInterface, BudgetEntityInterface } from '@budgie/contracts';

const FALLBACK_ROUTE = '/budget' as const;

const buildEventFormValues = (
    event: BudgetEntityInterface,
    categoryLimits: readonly BudgetCategoryLimitEntityInterface[]
): BudgetEventFormValues => ({
    name: event.name,
    tagId: isDefined(event.tagId) ? event.tagId : 0,
    startsAtMs: isDefined(event.startsAt) ? event.startsAt.getTime() : 0,
    endsAtMs: isDefined(event.endsAt) ? event.endsAt.getTime() : 0,
    overallLimit: convertFromMicroUnits(event.overallLimit),
    categoryLimits: categoryLimits.map(limit => ({
        categoryId: limit.categoryId,
        limitAmount: convertFromMicroUnits(limit.limitAmount),
        rolloverMode: limit.rolloverMode
    })),
    instrumentId: event.instrumentId
});

export const useBudgetEventForm = ({ defaultInstrumentId, editingId }: UseBudgetEventFormOptionsInterface) => {
    const { t } = useLingui();
    const { finishWhenFocused, run, isLoading: isSubmitting } = useScreenFlight();
    const isEditing = isPositiveNumber(editingId);
    const { budget: event, isLoading: isEventLoading, isError: isEventError } = useGetEventBudgetQuery(isEditing ? editingId : 0);
    const {
        categoryLimits,
        isLoading: isCategoryLimitsLoading,
        isError: isCategoryLimitsError
    } = useGetBudgetCategoryLimitsQuery(isEditing ? editingId : null);
    const defaultValues = useBudgetEventDefaultValues(defaultInstrumentId);

    const form = useForm<BudgetEventFormValues>({
        mode: 'onChange',
        resolver: standardSchemaResolver(Schema.toStandardSchemaV1(BudgetEventFormSchema)),
        defaultValues,
        values: isEditing && isDefined(event) && !isCategoryLimitsLoading ? buildEventFormValues(event, categoryLimits) : defaultValues,
        resetOptions: { keepDirtyValues: true, keepErrors: true }
    });

    const handleSubmit = () => {
        if (isEditing && (!isDefined(event) || isEventLoading || isCategoryLimitsLoading || isEventError || isCategoryLimitsError)) {
            return;
        }

        void form.handleSubmit(values =>
            run(
                Effect.gen(function* () {
                    const payload = buildBudgetEventPayload(values);
                    const budgetService = yield* BudgetService;

                    if (isPositiveNumber(editingId)) {
                        yield* budgetService.updateBudget(editingId, payload);
                    } else {
                        yield* budgetService.createBudget(payload);
                    }

                    yield* finishWhenFocused(() => void goBackOrReplace(FALLBACK_ROUTE));
                }).pipe(toastOnFailure(isEditing ? t`Could not save event` : t`Could not create event`))
            )
        )();
    };

    const handleCancel = () => {
        goBackOrReplace(FALLBACK_ROUTE);
    };

    const handleDelete = () =>
        run(
            Effect.gen(function* () {
                const confirmed = yield* confirmAlert({
                    title: t`Delete event?`,
                    message: t`This removes the event budget. Your transactions are not affected.`,
                    confirmText: t`Delete`,
                    cancelText: t`Cancel`,
                    isDestructive: true
                });

                if (!confirmed || !isPositiveNumber(editingId)) {
                    return;
                }

                const budgetService = yield* BudgetService;

                yield* budgetService.deleteBudget(editingId);
                yield* finishWhenFocused(() => void router.dismissTo(FALLBACK_ROUTE));
            }).pipe(toastOnFailure(t`Could not delete event`))
        );

    return {
        form,
        handleSubmit,
        handleDelete,
        handleCancel,
        isEditing,
        isLoading: isEditing && (isEventLoading || isCategoryLimitsLoading),
        isError: isEventError || isCategoryLimitsError,
        isUnavailable:
            isEditing &&
            !isSubmitting &&
            (isEventError || isCategoryLimitsError || (!isEventLoading && !isDefined(event)) || (isDefined(event) && isViewOnlyRow(event))),
        isSubmitting
    };
};
