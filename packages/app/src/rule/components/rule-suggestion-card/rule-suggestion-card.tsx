import { RuleService, SuggestRuleDataInterface } from '@budgie/rules';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Alert } from 'react-native';

import { useBottomChromeInset } from '@rnw-community/react-native-screen-chrome';
import { isDefined } from '@rnw-community/shared';

import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { RuleApplicationDrainerService } from '../../service/rule-application-drainer.service';
import { showRuleApplicationToast } from '../../utils/show-rule-application-toast.util';
import { SwipeableRuleCard } from '../swipeable-rule-card/swipeable-rule-card';

import { RuleSuggestionCardSelector } from './rule-suggestion-card.selector';

interface Props {
    readonly suggestRuleData: SuggestRuleDataInterface;
    readonly onRuleCreated: () => void;
    readonly onDismiss: () => void;
    readonly onCreatingChange?: (next: boolean) => void;
}

const confirmDuplicateRule = (ruleId: number, onEditExisting: (ruleId: number) => void) =>
    Effect.callback<boolean>(resume => {
        Alert.alert(t`Duplicate rule`, t`A rule with the same conditions already exists.`, [
            {
                text: t`Cancel`,
                style: 'cancel',
                onPress: () => {
                    resume(Effect.succeed(false));
                }
            },
            {
                text: t`Edit existing`,
                onPress: () => {
                    onEditExisting(ruleId);
                    resume(Effect.succeed(false));
                }
            },
            {
                text: t`Create anyway`,
                onPress: () => {
                    resume(Effect.succeed(true));
                }
            }
        ]);
    });

const createSuggestedRule = (
    suggestRuleData: SuggestRuleDataInterface,
    inset: number,
    onEditExisting: (ruleId: number) => void,
    onCreatingChange?: (next: boolean) => void
) =>
    Effect.suspend(() => {
        onCreatingChange?.(true);

        return Effect.gen(function* () {
            const ruleService = yield* RuleService;
            const ruleApplicationDrainerService = yield* RuleApplicationDrainerService;
            const rule = yield* ruleService.createFromSuggestion(suggestRuleData).pipe(
                Effect.catchTags({
                    RuleSuggestionDuplicateError: error =>
                        Effect.flatMap(confirmDuplicateRule(error.ruleId, onEditExisting), isConfirmed =>
                            isConfirmed ? ruleService.createFromSuggestionAllowingDuplicate(suggestRuleData) : Effect.succeed(null)
                        )
                })
            );

            if (!isDefined(rule)) {
                return false;
            }

            yield* Effect.forkDetach(
                ruleApplicationDrainerService.enqueueRuleApplication(
                    rule.id,
                    (result, error) => void showRuleApplicationToast(result, error, inset)
                )
            );

            return true;
        });
    }).pipe(
        Effect.tap(isCreated =>
            Effect.sync(() => {
                if (!isCreated) {
                    onCreatingChange?.(false);
                }
            })
        )
    );

export const RuleSuggestionCard = (props: Props) => {
    const { suggestRuleData, onRuleCreated, onDismiss, onCreatingChange } = props;
    const openRuleForm = useOpenModal('/rule-form');
    const { inset } = useBottomChromeInset();

    const handleYes = createSuggestedRule(suggestRuleData, inset, ruleId => void openRuleForm({ ruleId }), onCreatingChange);

    return (
        <SwipeableRuleCard
            descriptionText={t`Quick rule`}
            successMessage={<Trans>Rule created</Trans>}
            errorMessage={<Trans>Could not create rule</Trans>}
            cardTestID={RuleSuggestionCardSelector.Card}
            buttonTestID={RuleSuggestionCardSelector.CreateRuleButton}
            onYes={handleYes}
            onComplete={onRuleCreated}
            onDismiss={onDismiss}
        />
    );
};
