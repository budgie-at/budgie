import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { DELETE_RETURNED_INCOME_SQL, INSERT_REMOVED_INCOME_SQL } from './sql-factory/removed-income-sql.factory';

export class RemovedIncomeRepository extends Context.Service<RemovedIncomeRepository>()('@budgie/consolidation/RemovedIncomeRepository', {
    make: Effect.succeed({
        remember: (incomeId: number) =>
            Db.mutation(
                { type: 'insert', tables: ['transactions'] },
                Db.query(db => db.$client.unsafe(INSERT_REMOVED_INCOME_SQL, [incomeId]))
            ),
        forgetReturned: (incomeId: number) =>
            Db.mutation(
                { type: 'delete', tables: ['transactions'] },
                Db.query(db => db.$client.unsafe(DELETE_RETURNED_INCOME_SQL, [incomeId]))
            )
    })
}) {
    static readonly layer = Layer.effect(RemovedIncomeRepository, RemovedIncomeRepository.make);
}
