import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { ImpactFeedbackStyle } from 'expo-haptics';
import { Fragment } from 'react';
import { FormProvider } from 'react-hook-form';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { confirmAlert } from '../../../@generic/utils/confirm-alert/confirm-alert.util';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';
import { useRuleForm } from '../../hooks/use-rule-form.hook';
import { RuleFormSelector } from '../rule-form-layout/rule-form-layout.selector';
import { RuleFormScreen } from '../rule-form-screen/rule-form-screen';
import { RuleFormSubmitBar } from '../rule-form-submit-bar/rule-form-submit-bar';

import type { ConfirmAlertOptionsInterface } from '../../../@generic/interface/confirm-alert-options.interface';
import type { ModalResult } from '../../../@generic/type/modal-result.type';
import type { RuleCreateInputInterface, RuleWithRelationsEntityInterface } from '@budgie/contracts';

interface Props {
    readonly rule: RuleWithRelationsEntityInterface;
    readonly onSuccess: (result: ModalResult<'/rule-form'> | null) => void;
    readonly onCancel: () => void;
}

const confirmAndDeleteRule = (options: ConfirmAlertOptionsInterface, onConfirmed: () => void) =>
    appRuntime.runFork(
        logAndContinue(
            Effect.gen(function* () {
                const confirmed = yield* confirmAlert(options);

                if (confirmed) {
                    onConfirmed();
                }
            })
        )
    );

export const RuleFormEditContent = ({ rule, onSuccess, onCancel }: Props) => {
    const { t } = useLingui();
    const defaultValues: RuleCreateInputInterface = {
        enabled: rule.enabled,
        conditionMatchType: rule.conditionMatchType,
        conditions: rule.conditions.map(condition => ({
            field: condition.field,
            value: condition.value,
            operator: condition.operator,
            secondaryValue: condition.secondaryValue
        })),
        actions: rule.actions.map(action => ({
            type: action.type,
            tagId: action.tagId,
            categoryId: action.categoryId,
            accountId: action.accountId ?? null
        }))
    };

    const { form, handleSubmit, handleDelete, isSubmitting } = useRuleForm({ ruleId: rule.id, defaultValues, onSuccess });

    const [, hapticImpact] = useVibration();

    const handleDeleteConfirm = () => {
        confirmAndDeleteRule(
            {
                title: t`Delete this rule?`,
                message: t`Payments it already changed stay as they are.`,
                confirmText: t`Delete`,
                cancelText: t`Cancel`,
                isDestructive: true
            },
            () => {
                hapticImpact(ImpactFeedbackStyle.Heavy);
                handleDelete();
            }
        );
    };

    return (
        <FormProvider {...form}>
            <RuleFormScreen
                title={t`Edit Rule`}
                onCancel={onCancel}
                ruleId={rule.id}
                footer={<RuleFormSubmitBar submitLabel={t`Save rule`} isSubmitting={isSubmitting} onSubmit={handleSubmit} />}
            >
                <GroupedListSection footer={t`Payments this rule already changed stay as they are.`}>
                    <SettingsRow
                        icon={UserIconNameEnum.Trash2}
                        variant="destructive"
                        title={t`Delete rule`}
                        onPress={handleDeleteConfirm}
                        right={<Fragment />}
                        testID={RuleFormSelector.DeleteButton}
                        titleTestID={RuleFormSelector.DeleteButtonLabel}
                    />
                </GroupedListSection>
            </RuleFormScreen>
        </FormProvider>
    );
};
