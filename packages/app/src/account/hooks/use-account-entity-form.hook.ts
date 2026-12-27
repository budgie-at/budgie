import { AccountEntityInterface } from '@budgie/contracts';
import { t } from '@lingui/core/macro';
import * as Effect from 'effect/Effect';
import { router } from 'expo-router';
import { useForm } from 'react-hook-form';

import { isDefined } from '@rnw-community/shared';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { useScreenFlight } from '../../@generic/hook/use-screen-flight.hook';
import { useShowError } from '../../@generic/hook/use-show-error.hook';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { updateHouseholdAccountSharing } from '../../household/utils/update-household-account-sharing.util';
import { householdAccountShareDraftAtom } from '../constant/household-account-share-draft-atom.constant';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type * as Cause from 'effect/Cause';
import type { FieldValues, Resolver, UseFormHandleSubmit, UseFormReturn } from 'react-hook-form';

export const useAccountEntityForm = <T extends FieldValues>(
    resolver: Resolver<T>,
    values: T,
    onSubmit: (values: T) => Effect.Effect<AccountEntityInterface, Cause.YieldableError, AppServices>
): Omit<UseFormReturn<T>, 'handleSubmit'> & {
    readonly isSubmitting: boolean;
    readonly handleSubmit: ReturnType<UseFormHandleSubmit<T>>;
} => {
    const showError = useShowError();
    const { finishWhenFocused, run } = useScreenFlight();
    const form = useForm<T>({
        resolver,
        mode: 'onSubmit',
        values,
        resetOptions: { keepDirtyValues: true }
    });
    const { isSubmitting } = form.formState;

    const handleSubmit = (submittedValues: T) =>
        run(
            onSubmit(submittedValues).pipe(
                Effect.tap(account => {
                    const isShared = appAtomRegistry.get(householdAccountShareDraftAtom(account.id));

                    return isDefined(isShared) ? updateHouseholdAccountSharing([account.id], isShared) : Effect.void;
                }),
                Effect.tap(() => finishWhenFocused(() => void router.replace('/'))),
                toastOnFailure(t`Something went wrong`)
            )
        );

    const handleInvalid = () => void showError(new Error(t`Please check the account details`));

    return {
        ...form,
        isSubmitting,
        handleSubmit: form.handleSubmit(handleSubmit, handleInvalid)
    };
};
