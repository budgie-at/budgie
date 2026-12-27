import { makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, RuleActionTypeEnum, RuleConditionFieldEnum, RuleConditionOperatorEnum } from '@budgie/contracts';
import { RuleService } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';
import { queryRows } from '../../harness/cloud/share-harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { openDevice } from '../../harness/cloud/merge-devices';

interface RuleCaseInterface {
    readonly name: string;
    readonly before: readonly string[];
    readonly leading: readonly string[];
    readonly trailing: readonly string[];
    readonly result: readonly string[];
}

const cases: readonly RuleCaseInterface[] = [
    { name: 'both change the condition: the last upload wins', before: ['Coffee'], leading: ['Tea'], trailing: ['Milk'], result: ['Milk'] },
    { name: 'only the first changes it', before: ['Coffee'], leading: ['Tea'], trailing: ['Coffee'], result: ['Tea'] },
    {
        name: 'both add a condition on purpose: both stay',
        before: ['Coffee'],
        leading: ['Coffee', 'Tea'],
        trailing: ['Coffee', 'Milk'],
        result: ['Coffee', 'Milk', 'Tea']
    },
    {
        name: 'one changes the condition and the other adds one',
        before: ['Coffee'],
        leading: ['Tea'],
        trailing: ['Coffee', 'Milk'],
        result: ['Milk', 'Tea']
    },
    {
        name: 'one removes the first condition and the other changes the second',
        before: ['Coffee', 'Tea'],
        leading: ['Tea'],
        trailing: ['Coffee', 'Milk'],
        result: ['Milk']
    },
    {
        name: 'one replaces the first condition and the other removes the second',
        before: ['Coffee', 'Tea'],
        leading: ['Tea', 'Milk'],
        trailing: ['Coffee'],
        result: ['Milk']
    }
];

const start = startWith(device => [
    Effect.flatMap(device.accountId(), accountId =>
        seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, categoryId: null, accountId })
    )
]);

const saveRuleForm = ({ database, accountId }: Pick<ReturnType<typeof openDevice>, 'database' | 'accountId'>, titles: readonly string[]) =>
    Effect.gen(function* () {
        const [{ id }] = yield* queryRows<{ readonly id: number }>(database, 'SELECT id FROM rules');
        const target = { categoryId: null, tagId: null, accountId: yield* accountId() };

        yield* (yield* RuleService).updateById(id, {
            conditions: titles.map(value => ({
                field: RuleConditionFieldEnum.TITLE,
                operator: RuleConditionOperatorEnum.CONTAINS,
                value,
                secondaryValue: null
            })),
            actions: [{ type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, ...target }]
        });
    }).pipe(Effect.provide(RuleService.layer), Effect.provideService(Db, database));

describe('cloud-sync/a rule saved in the form on two devices', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('rule', it => {
        it.effect.each(cases.flatMap(testCase => [true, false].map(isPhoneFirst => ({ ...testCase, isPhoneFirst }))))(
            '$name, phone first $isPhoneFirst',
            testCase =>
                Effect.gen(function* () {
                    const { phone, tablet, cloud, both, exchange, exchanged } = yield* start;
                    const [leading, trailing] = testCase.isPhoneFirst ? [phone, tablet] : [tablet, phone];

                    cloud.isStrict = true;

                    yield* saveRuleForm(phone, testCase.before);
                    yield* exchange;
                    yield* saveRuleForm(leading, testCase.leading);
                    yield* saveRuleForm(trailing, testCase.trailing);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* exchanged();
                    yield* both(device =>
                        Effect.gen(function* () {
                            expect(yield* device.column('SELECT value FROM rule_conditions ORDER BY 1')).toEqual(testCase.result);
                            yield* device.expectCount('rule_actions', 1);
                        })
                    );
                })
        );

        it.effect('keeps a condition removed offline when an older version recreates it', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* saveRuleForm(phone, ['Coffee', 'Tea']);
                yield* exchange;
                yield* saveRuleForm(phone, ['Tea']);
                yield* tablet.run(`UPDATE rule_conditions SET sync_id = 'recreated-' || value`);
                yield* tablet.push;
                yield* phone.pull();
                yield* exchanged();
                yield* both(device =>
                    Effect.map(device.column('SELECT value FROM rule_conditions'), values => void expect(values).toEqual(['Tea']))
                );
            })
        );

        it.effect.each([true, false])('keeps one whole amount range when both devices change it, phone first %s', isPhoneFirst =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, exchanged } = yield* start;
                const [leading, trailing] = isPhoneFirst ? [phone, tablet] : [tablet, phone];

                yield* phone.run(`UPDATE rule_conditions SET field = 'AMOUNT', operator = 'BETWEEN', value = '10', secondary_value = '100'`);
                yield* exchange;
                yield* leading.run(`UPDATE rule_conditions SET value = '80'`);
                yield* trailing.run(`UPDATE rule_conditions SET secondary_value = '50'`);
                yield* leading.push;
                yield* trailing.pull();
                yield* exchanged();
                yield* both(device =>
                    Effect.map(
                        device.column(`SELECT value || '-' || secondary_value AS value FROM rule_conditions`),
                        values => void expect(values).toEqual(['10-50'])
                    )
                );
            })
        );

        it.effect('keeps an offline edit when an older version recreates the rows it did not change', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* saveRuleForm(phone, ['Coffee']);
                yield* exchange;
                yield* saveRuleForm(phone, ['Tea']);
                yield* tablet.run(
                    `INSERT INTO rule_conditions (sync_id, sync_zone, rule_id, field, operator, value)
                    SELECT 'recreated', sync_zone, rule_id, field, operator, value FROM rule_conditions`
                );
                yield* tablet.run(`DELETE FROM rule_conditions WHERE sync_id <> 'recreated'`);
                yield* tablet.push;
                yield* phone.pull();
                yield* exchanged();
                yield* both(device =>
                    Effect.map(device.column('SELECT value FROM rule_conditions'), values => void expect(values).toEqual(['Tea']))
                );
            })
        );
    });
});
