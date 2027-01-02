import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { isFinanceChatTool } from '../type-guard/is-finance-chat-tool.type-guard';
import { compareFinanceFacts } from '../utils/compare-finance-facts.util';
import { prepareFinanceComparison } from '../utils/prepare-finance-comparison.util';

import { FinanceEngineNative } from './finance-engine-native.service';
import { FinanceHouseholdService } from './finance-household.service';

import type { FinanceToolObservationInterface } from '@budgie/finance-chat';

export class FinanceEngineService extends Context.Service<FinanceEngineService>()('@budgie/app/FinanceEngineService', {
    make: Effect.gen(function* () {
        const permit = yield* Semaphore.make(1);
        const runTool = yield* FinanceEngineNative;
        const households = yield* FinanceHouseholdService;
        const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
        const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.JsonObject));

        return {
            compareTool: Effect.fn('FinanceEngineService.compareTool')(function* (observation: FinanceToolObservationInterface) {
                const [snapshotTime, household] = yield* Effect.timed(households.snapshot(observation.clock, observation.language));
                if (!isDefined(household)) {
                    return;
                }
                const { request, expected } = prepareFinanceComparison(observation, household);
                const [engineTime, actual] = yield* encode(request).pipe(Effect.flatMap(runTool), Effect.flatMap(decode), Effect.timed);
                const projected = yield* Schema.decodeUnknownEffect(Schema.JsonObject)(expected);
                const differences = compareFinanceFacts(projected, actual, household);
                const matches = isEmptyArray(differences);

                yield* (
                    matches ? Effect.logInfo('Finance tool shadow match' as const) : Effect.logWarning('Finance tool shadow mismatch')
                ).pipe(
                    Effect.annotateLogs({
                        tool: isFinanceChatTool(observation.tool) ? observation.tool : 'UNKNOWN',
                        snapshotMs: Duration.toMillis(snapshotTime),
                        engineMs: Duration.toMillis(engineTime),
                        transactionCount: household.transactions.length,
                        ...(!matches && { differences })
                    })
                );
            }, permit.withPermits(1))
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceEngineService, FinanceEngineService.make).pipe(
        Layer.provide(FinanceHouseholdService.layer)
    );
}
