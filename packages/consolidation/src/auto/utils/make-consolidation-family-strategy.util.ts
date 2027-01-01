import { Db, YIELD_TO_UI } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import type { ConsolidationFamilyDefinitionInterface } from '../interface/consolidation-family-definition.interface';
import type { ConsolidationFamilyPrepareResultInterface } from '../interface/consolidation-family-prepare-result.interface';
import type { ConsolidationFamilyRunContextInterface } from '../interface/consolidation-family-run-context.interface';
import type { ConsolidationFamilyRunResultInterface } from '../interface/consolidation-family-run-result.interface';
import type { ConsolidationScanScopeInterface, DbError } from '@budgie/contracts';

const TRANSACTION_BATCH_SIZE = 25;
const EMPTY_PREPARE_RESULT: ConsolidationFamilyPrepareResultInterface = {
    repairedCount: 0,
    releasedTransactionIds: []
};

export const makeConsolidationFamilyStrategy = <Candidate>(
    definition: ConsolidationFamilyDefinitionInterface<Candidate>,
    shouldRepeatPass?: () => boolean
) => {
    const getScopeTransactionIds = definition.getScopeTransactionIds ?? definition.getSourceTransactionIds;
    const prepareProcess = definition.prepareProcess ?? (() => Effect.succeed(EMPTY_PREPARE_RESULT));

    const getCandidateKey = (candidate: Candidate): string => definition.getSourceTransactionIds(candidate).join(',');

    const isCandidateRunnable = (
        candidate: Candidate,
        blockedSourceTransactionIds: ReadonlySet<number>,
        scopeTransactionIds: ReadonlySet<number> | null,
        failedCandidateKeys: ReadonlySet<string>
    ): boolean =>
        (!isDefined(scopeTransactionIds) ||
            getScopeTransactionIds(candidate).some(scopeTransactionId => scopeTransactionIds.has(scopeTransactionId))) &&
        !failedCandidateKeys.has(getCandidateKey(candidate)) &&
        definition.getSourceTransactionIds(candidate).every(sourceTransactionId => !blockedSourceTransactionIds.has(sourceTransactionId));

    const buildBlockedSourceTransactionIds = (candidates: readonly Candidate[]): number[] =>
        candidates.flatMap(candidate => definition.getSourceTransactionIds(candidate));

    const buildRunnableCandidates = Effect.fnUntraced(function* (
        scope: ConsolidationScanScopeInterface | null,
        blockedSourceTransactionIds: ReadonlySet<number>,
        failedCandidateKeys: ReadonlySet<string>
    ) {
        const candidates = yield* definition.findCandidates(scope);

        if (!isNotEmptyArray(candidates)) {
            return [];
        }

        const scopeTransactionIds = isDefined(scope) ? new Set(scope.transactionIds) : null;
        const runnableCandidates = candidates.filter(candidate =>
            isCandidateRunnable(candidate, blockedSourceTransactionIds, scopeTransactionIds, failedCandidateKeys)
        );

        if (isNotEmptyArray(runnableCandidates)) {
            yield* YIELD_TO_UI;
        }

        return runnableCandidates;
    });

    const processChunk = Effect.fnUntraced(
        function* (
            candidates: readonly Candidate[],
            findCandidates: Effect.Effect<readonly Candidate[], DbError, Db>,
            matchedAtChanges: number
        ) {
            const isStale = (yield* Db.totalChanges) !== matchedAtChanges;
            const currentCandidates = isStale ? yield* Effect.map(findCandidates, Arr.intersection(candidates)) : candidates;
            const succeededCandidates: Candidate[] = [];
            const failedCandidates: Candidate[] = [];

            for (const candidate of currentCandidates.slice(0, TRANSACTION_BATCH_SIZE)) {
                const isConsolidated = yield* definition.consolidateCandidate(candidate);

                (isConsolidated ? succeededCandidates : failedCandidates).push(candidate);
            }

            return {
                succeededCandidates,
                failedCandidates,
                remainingCandidates: currentCandidates.slice(TRANSACTION_BATCH_SIZE),
                totalChanges: yield* Db.totalChanges
            };
        },
        effect => Db.transaction(effect)
    );

    const findAndProcess = Effect.fnUntraced(function* (findCandidates: Effect.Effect<readonly Candidate[], DbError, Db>) {
        let matchedAtChanges = yield* Db.totalChanges;
        const candidates = yield* findCandidates;
        const succeededCandidates: Candidate[] = [];
        const failedCandidates: Candidate[] = [];

        let remainingCandidates = candidates;

        while (isNotEmptyArray(remainingCandidates)) {
            const result = yield* processChunk(remainingCandidates, findCandidates, matchedAtChanges);

            succeededCandidates.push(...result.succeededCandidates);
            failedCandidates.push(...result.failedCandidates);
            matchedAtChanges = result.totalChanges;
            remainingCandidates = result.remainingCandidates;

            if (isNotEmptyArray(remainingCandidates)) {
                yield* YIELD_TO_UI;
            }
        }

        return { found: candidates.length, succeededCandidates, failedCandidates };
    });

    return {
        preview: Effect.fn('ConsolidationFamilyStrategyService.preview')(function* (context: ConsolidationFamilyRunContextInterface) {
            const candidates = yield* buildRunnableCandidates(context.scope, context.blockedSourceTransactionIds, new Set());

            return {
                blockedSourceTransactionIds: buildBlockedSourceTransactionIds(candidates),
                found: candidates.length
            };
        }),
        process: Effect.fn('ConsolidationFamilyStrategyService.process')(function* (context: ConsolidationFamilyRunContextInterface) {
            const prepareResult = yield* prepareProcess(context);
            const familyScope =
                isDefined(context.scope) && isNotEmptyArray(prepareResult.releasedTransactionIds)
                    ? {
                          ...context.scope,
                          transactionIds: [...new Set([...context.scope.transactionIds, ...prepareResult.releasedTransactionIds])]
                      }
                    : context.scope;

            const succeededBlockedSourceTransactionIds = new Set<number>();
            const localBlockedSourceTransactionIds = new Set<number>(context.blockedSourceTransactionIds);
            const failedCandidateKeys = new Set<string>();
            let consolidated = 0;
            let found = 0;
            let shouldContinue = true;

            const processPass = Effect.fnUntraced(function* (foundBefore: number) {
                const {
                    found: foundNow,
                    succeededCandidates,
                    failedCandidates
                } = yield* findAndProcess(buildRunnableCandidates(familyScope, localBlockedSourceTransactionIds, failedCandidateKeys));

                if (!isPositiveNumber(foundNow)) {
                    return { consolidated: 0, found: foundBefore };
                }

                const foundInPass = foundBefore + foundNow;

                for (const sourceTransactionId of buildBlockedSourceTransactionIds(succeededCandidates)) {
                    succeededBlockedSourceTransactionIds.add(sourceTransactionId);
                    localBlockedSourceTransactionIds.add(sourceTransactionId);
                }

                for (const failedCandidate of failedCandidates) {
                    failedCandidateKeys.add(getCandidateKey(failedCandidate));
                }

                context.onProgress?.(foundInPass);
                yield* YIELD_TO_UI;

                return { consolidated: succeededCandidates.length, found: foundInPass };
            });

            while (shouldContinue) {
                const { consolidated: consolidatedInPass, found: foundAfterPass } = yield* processPass(found);

                consolidated += consolidatedInPass;
                found = foundAfterPass;
                shouldContinue =
                    definition.shouldRepeatAfterSuccessfulPass === true && consolidatedInPass > 0 && (shouldRepeatPass?.() ?? true);
            }

            return {
                blockedSourceTransactionIds: [...succeededBlockedSourceTransactionIds],
                releasedTransactionIds: [...prepareResult.releasedTransactionIds],
                consolidated: Math.max(consolidated, prepareResult.repairedCount),
                found: Math.max(found, prepareResult.repairedCount)
            } satisfies ConsolidationFamilyRunResultInterface;
        }),
        processMatches: Effect.fn('ConsolidationFamilyStrategyService.processMatches')(function* (
            findCandidates: Effect.Effect<readonly Candidate[], DbError, Db>
        ) {
            const { succeededCandidates } = yield* findAndProcess(findCandidates);

            return succeededCandidates.length;
        })
    };
};
