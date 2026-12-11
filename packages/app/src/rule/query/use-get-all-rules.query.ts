import {
    AccountEntityTable,
    CategoryEntityTable,
    DefaultCategoryTranslationEntityTable,
    RuleActionEntityTable,
    RuleConditionEntityTable,
    RuleEntityTable,
    TagEntityTable
} from '@budgie/contracts';
import { RuleRepository } from '@budgie/rules';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { getOverlappingRuleIds } from '../utils/get-overlapping-rule-ids.util';

import type { LanguageEnum } from '@budgie/contracts';

const EMPTY_OVERLAPPING_RULE_IDS: ReadonlySet<number> = new Set();

export const allRulesAtom = databaseQueryFamily(
    [
        RuleEntityTable,
        RuleConditionEntityTable,
        RuleActionEntityTable,
        CategoryEntityTable,
        DefaultCategoryTranslationEntityTable,
        TagEntityTable,
        AccountEntityTable
    ],
    RuleRepository,
    (ruleRepository, language: LanguageEnum) => ruleRepository.findAllWithActionsAndCategories(language)
);

const overlappingRuleIdsAtom = Atom.family((language: LanguageEnum) =>
    Atom.map(allRulesAtom(language), result => AsyncResult.map(result, getOverlappingRuleIds))
);

export const useGetAllRulesQuery = () => {
    const language = useSetting('language');
    const result = useLiveAtomValue(allRulesAtom(language));

    return { rules: AsyncResult.getOrElse(result, () => null), isLoading: AsyncResult.isInitial(result) };
};

export const useOverlappingRuleIds = (): ReadonlySet<number> => {
    const language = useSetting('language');
    const result = useLiveAtomValue(overlappingRuleIdsAtom(language));

    return AsyncResult.getOrElse(result, () => EMPTY_OVERLAPPING_RULE_IDS);
};
