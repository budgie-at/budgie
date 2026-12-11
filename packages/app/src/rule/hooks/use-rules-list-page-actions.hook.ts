import { RuleWithActionsRelationsEntityInterface, UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { RuleService } from '@budgie/rules';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { useCreateAction } from '../../@generic/hook/use-create-action.hook';
import { useOpenModal } from '../../@generic/hook/use-open-modal/use-open-modal.hook';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { useGetAllRulesQuery, useOverlappingRuleIds } from '../query/use-get-all-rules.query';
import { RulesPageSelector } from '../selector/rules-page.selector';

export const useRulesListPageActions = () => {
    const { t } = useLingui();
    const { rules } = useGetAllRulesQuery();
    const overlappingRuleIds = useOverlappingRuleIds();
    const openRuleForm = useOpenModal('/rule-form');

    const handleDeleteRule = (id: number) =>
        Effect.flatMap(RuleService, ruleService => ruleService.archiveById(id)).pipe(toastOnFailure(t`Could not delete rule`));

    const handleToggleRule = (rule: Pick<RuleWithActionsRelationsEntityInterface, 'id'>, enabled: boolean) => {
        appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(RuleService, ruleService => ruleService.toggleEnabled(rule.id, enabled)).pipe(
                    toastOnFailure(t`Could not update rule`)
                )
            )
        );
    };

    const handleOpenRule = (rule: Pick<RuleWithActionsRelationsEntityInterface, 'id'>) => {
        openRuleForm({ ruleId: rule.id });
    };

    const handleCreateRule = () => {
        openRuleForm();
    };

    useCreateAction({
        icon: UserIconNameEnum.Zap,
        label: t`Rule`,
        variant: 'cyan',
        onPress: handleCreateRule,
        testID: RulesPageSelector.CreateButton
    });

    return { rules, overlappingRuleIds, handleDeleteRule, handleOpenRule, handleToggleRule };
};
