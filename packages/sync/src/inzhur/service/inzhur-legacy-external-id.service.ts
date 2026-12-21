import { TransactionEntryRepository, TransactionRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-legacy-operation-external-id-prefix.constant';
import { INZHUR_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-operation-external-id-prefix.constant';
import { inzhurLegacySecondsToEpochSeconds } from '../utils/inzhur-legacy-seconds-to-epoch-seconds.util';
import { isInzhurOperationExternalId } from '../utils/is-inzhur-operation-external-id.util';
import { parseInzhurOperationExternalId } from '../utils/parse-inzhur-operation-external-id.util';

export class InzhurLegacyExternalIdService extends Context.Service<InzhurLegacyExternalIdService>()(
    '@budgie/sync/InzhurLegacyExternalIdService',
    {
        make: Effect.gen(function* () {
            const transactionEntryRepository = yield* TransactionEntryRepository;
            const transactionRepository = yield* TransactionRepository;
            const transactionService = yield* TransactionService;
            const millisecondsPerSecond = 1000;
            const isLegacy = (id: string | null | undefined): id is string =>
                isDefined(id) && id.startsWith(INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX);
            const splitLegacy = (externalId: string) => {
                const [seconds = '', ...rest] = externalId.slice(INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX.length).split(':');

                return {
                    correctedSeconds: inzhurLegacySecondsToEpochSeconds(seconds),
                    rest
                };
            };
            const convertedIdOf = (externalId: string) =>
                `${INZHUR_OPERATION_EXTERNAL_ID_PREFIX}${Object.values(splitLegacy(externalId)).flat().join(':')}`;

            return {
                convert: Effect.fn('InzhurLegacyExternalIdService.convert')(function* (accountIds: readonly number[]) {
                    let earliestConvertedAt = Number.POSITIVE_INFINITY;
                    let latestOperationAt = 0;
                    const transactions = yield* transactionRepository.findByAccountIdsWithEntries(accountIds);
                    const operationIdsOf = (transaction: (typeof transactions)[number]) =>
                        [transaction.externalId, ...transaction.entries.map(entry => entry.externalId)].filter(isInzhurOperationExternalId);
                    const holdersOfConvertedId = new Map<string, (typeof transactions)[number][]>();

                    for (const transaction of transactions) {
                        for (const id of operationIdsOf(transaction).filter(candidate => !isLegacy(candidate))) {
                            holdersOfConvertedId.set(id, [...(holdersOfConvertedId.get(id) ?? []), transaction]);
                        }
                    }

                    const purgedIds = new Set<number>();

                    for (const transaction of transactions) {
                        const legacyIds = operationIdsOf(transaction).filter(isLegacy);
                        const twins = legacyIds.flatMap(id =>
                            (holdersOfConvertedId.get(convertedIdOf(id)) ?? []).filter(holder => holder.id !== transaction.id)
                        );

                        for (const id of legacyIds) {
                            earliestConvertedAt = Math.min(earliestConvertedAt, splitLegacy(id).correctedSeconds * millisecondsPerSecond);
                        }

                        if (isLegacy(transaction.externalId)) {
                            if (isNotEmptyArray(twins)) {
                                purgedIds.add(transaction.id);
                            }
                        } else {
                            for (const twin of twins.filter(holder => isInzhurOperationExternalId(holder.externalId))) {
                                purgedIds.add(twin.id);
                            }
                        }
                    }

                    yield* Effect.forEach([...purgedIds], id => transactionService.purgeById(id), { discard: true });

                    for (const transaction of transactions.filter(candidate => !purgedIds.has(candidate.id))) {
                        if (isLegacy(transaction.externalId)) {
                            yield* transactionRepository.updateById(transaction.id, {
                                externalId: convertedIdOf(transaction.externalId),
                                operatedAt: DateTime.toDateUtc(
                                    DateTime.makeUnsafe(splitLegacy(transaction.externalId).correctedSeconds * millisecondsPerSecond)
                                )
                            });
                        }

                        for (const entry of transaction.entries.filter(candidate => isLegacy(candidate.externalId))) {
                            yield* transactionEntryRepository.updateById(entry.id, { externalId: convertedIdOf(entry.externalId ?? '') });
                        }

                        for (const id of operationIdsOf(transaction)) {
                            const occurredAt = parseInzhurOperationExternalId(id)?.occurredAt.getTime();

                            if (isDefined(occurredAt)) {
                                latestOperationAt = Math.max(latestOperationAt, occurredAt);
                            }
                        }
                    }

                    return { earliestConvertedAt, latestOperationAt };
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(InzhurLegacyExternalIdService, InzhurLegacyExternalIdService.make).pipe(
        Layer.provide([TransactionEntryRepository.layer, TransactionRepository.layer, TransactionService.layer])
    );
}
