import { RuleActionTypeEnum, RuleConditionFieldEnum, RuleConditionMatchTypeEnum, RuleConditionOperatorEnum } from '@budgie/contracts';
import { RuleRepository, RuleService } from '@budgie/rules';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer, testDb, testSeedService } from './context';

interface RuleSaveInterface {
    readonly name: string;
    readonly values: readonly string[];
    readonly tags: readonly string[];
    readonly conditionIds: readonly (number | null)[];
    readonly actionIds: readonly (number | null)[];
    readonly isWritten: boolean;
}

const cases: readonly RuleSaveInterface[] = [
    { name: 'nothing', values: ['Tea', 'Milk'], tags: ['a', 'b'], conditionIds: [0, 1], actionIds: [0, 1], isWritten: false },
    { name: 'a changed condition', values: ['Tea', 'Cake'], tags: ['a', 'b'], conditionIds: [0, 1], actionIds: [0, 1], isWritten: true },
    { name: 'the first condition removed', values: ['Milk'], tags: ['a', 'b'], conditionIds: [1], actionIds: [0, 1], isWritten: true },
    {
        name: 'an added condition',
        values: ['Tea', 'Milk', 'Cake'],
        tags: ['a', 'b'],
        conditionIds: [0, 1, null],
        actionIds: [0, 1],
        isWritten: true
    },
    { name: 'a changed action', values: ['Tea', 'Milk'], tags: ['a', 'c'], conditionIds: [0, 1], actionIds: [0, 1], isWritten: true },
    { name: 'the first action removed', values: ['Tea', 'Milk'], tags: ['b'], conditionIds: [0, 1], actionIds: [1], isWritten: true },
    { name: 'no rows left', values: [], tags: [], conditionIds: [], actionIds: [], isWritten: true }
];

layer(TestLayer)('rule save', it => {
    it.effect.each(cases)('keeps the ids of the rows after saving $name', ({ values, tags, conditionIds, actionIds, isWritten }) =>
        Effect.gen(function* () {
            const ruleService = yield* RuleService;
            const ruleRepository = yield* RuleRepository;
            const tagIds = new Map<string, number>();

            for (const title of ['a', 'b', 'c']) {
                tagIds.set(title, (yield* testSeedService.tag(title)).id);
            }

            const toInput = (titles: readonly string[], tagTitles: readonly string[]) => ({
                conditions: titles.map(value => ({
                    field: RuleConditionFieldEnum.TITLE,
                    operator: RuleConditionOperatorEnum.CONTAINS,
                    value,
                    secondaryValue: null
                })),
                actions: tagTitles.map(title => ({
                    type: RuleActionTypeEnum.ADD_TAG,
                    categoryId: null,
                    tagId: tagIds.get(title) ?? 0,
                    accountId: null
                }))
            });
            const { id } = yield* ruleService.create({
                enabled: true,
                conditionMatchType: RuleConditionMatchTypeEnum.ALL,
                ...toInput(['Tea', 'Milk'], ['a', 'b'])
            });
            const before = yield* Effect.fromNullishOr(yield* ruleRepository.findByIdWithRelations(id));

            yield* testDb.$client.unsafe('DELETE FROM sync_outbox');
            yield* ruleService.updateById(id, toInput(values, tags));

            const after = yield* Effect.fromNullishOr(yield* ruleRepository.findByIdWithRelations(id));
            const labelOf = (rows: readonly { readonly syncId: string | null }[], syncId: string | null) => {
                const index = rows.findIndex(row => row.syncId === syncId);

                return index === -1 ? null : index;
            };

            expect(after.conditions.map(({ value }) => value)).toEqual([...values]);
            expect(after.actions.map(({ tagId }) => tagId)).toEqual(tags.map(title => tagIds.get(title) ?? 0));
            expect(after.conditions.map(({ syncId }) => labelOf(before.conditions, syncId))).toEqual([...conditionIds]);
            expect(after.actions.map(({ syncId }) => labelOf(before.actions, syncId))).toEqual([...actionIds]);
            expect(yield* testDb.$client.unsafe('SELECT 1 FROM sync_outbox')).toHaveLength(isWritten ? 1 : 0);
        })
    );

    it.effect('keeps the id of a changed amount when the title before it is removed', () =>
        Effect.gen(function* () {
            const ruleService = yield* RuleService;
            const ruleRepository = yield* RuleRepository;
            const amountOver = (value: string) => ({
                field: RuleConditionFieldEnum.AMOUNT,
                operator: RuleConditionOperatorEnum.GREATER_THAN,
                value,
                secondaryValue: null
            });
            const title = {
                field: RuleConditionFieldEnum.TITLE,
                operator: RuleConditionOperatorEnum.CONTAINS,
                value: 'Coffee',
                secondaryValue: null
            };
            const { id } = yield* ruleService.create({
                enabled: true,
                conditionMatchType: RuleConditionMatchTypeEnum.ALL,
                conditions: [title, amountOver('10')],
                actions: []
            });
            const before = yield* Effect.fromNullishOr(yield* ruleRepository.findByIdWithRelations(id));

            yield* ruleService.updateById(id, { conditions: [amountOver('20')] });

            const after = yield* Effect.fromNullishOr(yield* ruleRepository.findByIdWithRelations(id));

            expect(after.conditions.map(({ syncId, value }) => ({ syncId, value }))).toEqual([
                { syncId: before.conditions[1].syncId, value: '20' }
            ]);
        })
    );
});
