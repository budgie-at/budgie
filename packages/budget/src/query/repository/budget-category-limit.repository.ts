import { BudgetCategoryLimitEntityTable, Db } from '@budgie/contracts';
import { and, inArray, isNull, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { BudgetCategoryLimitTuneInputInterface } from '../../tuning/interface/budget-category-limit-tune-input.interface';
import type {
    BudgetCategoryLimitBulkUpdateInputInterface,
    BudgetCategoryLimitCreateEntityInterface,
    BudgetRolloverModeEnum
} from '@budgie/contracts';

export class BudgetCategoryLimitRepository extends Context.Service<BudgetCategoryLimitRepository>()(
    '@budgie/budget/BudgetCategoryLimitRepository',
    {
        make: Effect.sync(() => {
            const updateBatchSize = 100;

            return {
                bulkCreate: Effect.fn('BudgetCategoryLimitRepository.bulkCreate')(function* (
                    inputs: BudgetCategoryLimitCreateEntityInterface[]
                ) {
                    if (!isNotEmptyArray(inputs)) {
                        return [];
                    }

                    return yield* Db.query(db => db.insert(BudgetCategoryLimitEntityTable).values(inputs).returning());
                }),
                bulkUpdate: Effect.fn('BudgetCategoryLimitRepository.bulkUpdate')(function* (
                    updates: BudgetCategoryLimitBulkUpdateInputInterface[]
                ) {
                    if (!isNotEmptyArray(updates)) {
                        return [];
                    }

                    const batches = yield* Effect.forEach(Arr.chunksOf(updates, updateBatchSize), batch => {
                        const whenLimitAmount = sql.join(
                            batch.map(update => sql`WHEN ${update.id} THEN ${update.limitAmount}`),
                            sql` `
                        );
                        const rolloverClauses = batch.flatMap(update =>
                            isDefined(update.rolloverMode) ? [sql`WHEN ${update.id} THEN ${update.rolloverMode}`] : []
                        );
                        const userEditedAtClauses = batch.flatMap(update =>
                            isDefined(update.userEditedAt)
                                ? [sql`WHEN ${update.id} THEN ${Math.floor(update.userEditedAt.getTime() / 1000)}`]
                                : []
                        );

                        return Db.query(db =>
                            db
                                .update(BudgetCategoryLimitEntityTable)
                                .set({
                                    limitAmount: sql<number>`CASE ${BudgetCategoryLimitEntityTable.id} ${whenLimitAmount} END`,
                                    ...(isNotEmptyArray(rolloverClauses) && {
                                        rolloverMode: sql<BudgetRolloverModeEnum>`CASE ${BudgetCategoryLimitEntityTable.id} ${sql.join(rolloverClauses, sql` `)} ELSE ${BudgetCategoryLimitEntityTable.rolloverMode} END`
                                    }),
                                    ...(isNotEmptyArray(userEditedAtClauses) && {
                                        userEditedAt: sql<Date | null>`CASE ${BudgetCategoryLimitEntityTable.id} ${sql.join(userEditedAtClauses, sql` `)} ELSE ${BudgetCategoryLimitEntityTable.userEditedAt} END`
                                    })
                                })
                                .where(
                                    inArray(
                                        BudgetCategoryLimitEntityTable.id,
                                        batch.map(update => update.id)
                                    )
                                )
                                .returning()
                        );
                    });

                    return batches.flat();
                }),
                bulkDelete: Effect.fn('BudgetCategoryLimitRepository.bulkDelete')(function* (ids: number[]) {
                    if (!isNotEmptyArray(ids)) {
                        return;
                    }

                    yield* Db.query(db =>
                        db
                            .update(BudgetCategoryLimitEntityTable)
                            .set({ deletedAt: new Date() })
                            .where(and(inArray(BudgetCategoryLimitEntityTable.id, ids), isNull(BudgetCategoryLimitEntityTable.deletedAt)))
                    );
                }),
                applyTunedLimits: Effect.fn('BudgetCategoryLimitRepository.applyTunedLimits')(function* (
                    updates: readonly BudgetCategoryLimitTuneInputInterface[]
                ) {
                    if (!isNotEmptyArray(updates)) {
                        return;
                    }

                    yield* Effect.forEach(
                        Arr.chunksOf(updates, updateBatchSize),
                        batch => {
                            const whenLimitAmount = sql.join(
                                batch.map(update => sql`WHEN ${update.id} THEN ${update.limitAmount}`),
                                sql` `
                            );

                            return Db.query(db =>
                                db
                                    .update(BudgetCategoryLimitEntityTable)
                                    .set({
                                        limitAmount: sql<number>`CASE ${BudgetCategoryLimitEntityTable.id} ${whenLimitAmount} END`
                                    })
                                    .where(
                                        inArray(
                                            BudgetCategoryLimitEntityTable.id,
                                            batch.map(update => update.id)
                                        )
                                    )
                            );
                        },
                        { discard: true }
                    );
                }),
                getByBudget: (budgetId: number) =>
                    Db.query(db =>
                        db.query.BudgetCategoryLimitEntityTable.findMany({
                            where: { budgetId, deletedAt: { isNull: true } },
                            orderBy: { categoryId: 'asc' }
                        })
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(BudgetCategoryLimitRepository, BudgetCategoryLimitRepository.make);
}
