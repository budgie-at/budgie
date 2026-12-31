import { logAndContinue } from '@budgie/contracts';
import { InstallmentPlanService } from '@budgie/ledger';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { NotificationFeedbackType } from 'expo-haptics';
import { useFormContext, useFormState } from 'react-hook-form';

import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { useProcessingHaptic } from '../../../@generic/hook/use-processing-haptic.hook';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { ConvertToInstallmentModalSelector } from '../../../app/convert-to-installment-modal.selector';

import type { ConvertToInstallmentFormValues } from '../../constant/convert-to-installment-form-schema.constant';
import type { ConvertToInstallmentModalParamsInterface } from '../../interface/convert-to-installment-modal-params.interface';
import type { InstallmentSplitInterface } from '../../interface/installment-split.interface';

interface Props {
    readonly params: Pick<ConvertToInstallmentModalParamsInterface, 'transactionId'>;
    readonly split: Pick<InstallmentSplitInterface, 'installmentCount' | 'planTotal' | 'isSplittable'>;
    readonly recoveryNote: string;
    readonly onResolve: (accountId: number) => void;
}

export const ConvertToInstallmentCreateButton = ({ params, split, recoveryNote, onResolve }: Props) => {
    const { t } = useLingui();
    const { control, handleSubmit } = useFormContext<ConvertToInstallmentFormValues>();
    const { isValid, isSubmitting } = useFormState({ control });
    const { installmentCount, planTotal, isSplittable } = split;
    const [hapticNotification] = useVibration();

    useProcessingHaptic(isSubmitting);

    const handleCreate = () =>
        void handleSubmit(values =>
            appRuntime.runPromise(
                logAndContinue(
                    Effect.flatMap(InstallmentPlanService, installmentPlanService =>
                        installmentPlanService.convertExpense({
                            transactionId: params.transactionId,
                            installmentCount: values.installmentCount,
                            totalAmount: planTotal,
                            title: values.title
                        })
                    ).pipe(
                        Effect.tap(({ accountId }) =>
                            Effect.sync(() => {
                                hapticNotification(NotificationFeedbackType.Success);
                                onResolve(accountId);
                            })
                        ),
                        toastOnFailure(t`Could not create plan`, t`Please try again`)
                    )
                )
            )
        )();

    const isReady = isValid && isSplittable;
    const createLabel = t({ message: plural(installmentCount, { one: 'Split into # payment', other: 'Split into # payments' }) });

    return (
        <EntityFormSubmitButton
            label={createLabel}
            isReady={isReady}
            isLoading={isSubmitting}
            onPress={handleCreate}
            {...(!isSplittable && { accessibilityHint: recoveryNote })}
            testID={ConvertToInstallmentModalSelector.CreateButton}
        />
    );
};
