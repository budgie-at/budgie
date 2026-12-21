import { TransactionEntryRepository, TransactionRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-legacy-operation-external-id-prefix.constant';
import { INZHUR_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-operation-external-id-prefix.constant';
import { inzhurLegacySecondsToEpochSeconds } from '../utils/inzhur-legacy-seconds-to-epoch-seconds.util';
import { isInzhurOperationExternalId } from '../utils/is-inzhur-operation-external-id.util';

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
                    const liveConvertedIds = new Set(
                        transactions.flatMap(transaction =>
                            [transaction.externalId, ...transaction.entries.map(entry => entry.externalId)]
                                .filter(isNotEmptyString)
                                .filter(id => id.startsWith(INZHUR_OPERATION_EXTERNAL_ID_PREFIX))
                        )
                    );

                    const duplicates = transactions.filter(transaction =>
                        [transaction.externalId, ...transaction.entries.map(entry => entry.externalId)]
                            .filter(isLegacy)
                            .some(id => liveConvertedIds.has(convertedIdOf(id)))
                    );

                    yield* Effect.forEach(duplicates, transaction => transactionService.purgeById(transaction.id), { discard: true });

                    for (const transaction of transactions.filter(candidate => !duplicates.includes(candidate))) {
                        let operatedAt = transaction.operatedAt.getTime();

                        if (isLegacy(transaction.externalId)) {
                            operatedAt = splitLegacy(transaction.externalId).correctedSeconds * millisecondsPerSecond;
                            earliestConvertedAt = Math.min(earliestConvertedAt, operatedAt);
                            yield* transactionRepository.updateById(transaction.id, {
                                externalId: convertedIdOf(transaction.externalId),
                                operatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(operatedAt))
                            });
                        }

                        for (const entry of transaction.entries) {
                            if (isLegacy(entry.externalId)) {
                                const entryConvertedAt = splitLegacy(entry.externalId).correctedSeconds * millisecondsPerSecond;

                                earliestConvertedAt = Math.min(earliestConvertedAt, entryConvertedAt);
                                operatedAt = isLegacy(transaction.externalId) ? operatedAt : entryConvertedAt;
                                yield* transactionEntryRepository.updateById(entry.id, { externalId: convertedIdOf(entry.externalId) });
                            }
                        }

                        if (
                            isInzhurOperationExternalId(transaction.externalId) ||
                            transaction.entries.some(entry => isInzhurOperationExternalId(entry.externalId))
                        ) {
                            latestOperationAt = Math.max(latestOperationAt, operatedAt);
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
