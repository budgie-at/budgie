import { TransactionEntryRepository, TransactionRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { kyivWallClockToEpochMilliseconds } from '../../core/utils/kyiv-wall-clock-to-epoch-milliseconds.util';
import { INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-legacy-operation-external-id-prefix.constant';
import { INZHUR_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-operation-external-id-prefix.constant';

export class InzhurLegacyExternalIdService extends Context.Service<InzhurLegacyExternalIdService>()(
    '@budgie/sync/InzhurLegacyExternalIdService',
    {
        make: Effect.gen(function* () {
            const transactionEntryRepository = yield* TransactionEntryRepository;
            const transactionRepository = yield* TransactionRepository;
            const millisecondsPerSecond = 1000;
            const isLegacy = (id: string | null | undefined): id is string =>
                isDefined(id) && id.startsWith(INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX);
            const splitLegacy = (externalId: string) => {
                const [seconds = '', ...rest] = externalId.slice(INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX.length).split(':');

                return {
                    correctedSeconds: Math.round(
                        kyivWallClockToEpochMilliseconds(Number(seconds) * millisecondsPerSecond) / millisecondsPerSecond
                    ),
                    rest
                };
            };
            const convertedIdOf = (externalId: string) =>
                `${INZHUR_OPERATION_EXTERNAL_ID_PREFIX}${Object.values(splitLegacy(externalId)).flat().join(':')}`;

            return {
                convert: Effect.fn('InzhurLegacyExternalIdService.convert')(function* (accountIds: readonly number[]) {
                    let earliestConvertedAt = Number.POSITIVE_INFINITY;

                    for (const transaction of yield* transactionRepository.findByAccountIdsWithEntries(accountIds)) {
                        if (isLegacy(transaction.externalId)) {
                            const convertedAt = splitLegacy(transaction.externalId).correctedSeconds * millisecondsPerSecond;

                            earliestConvertedAt = Math.min(earliestConvertedAt, convertedAt);
                            yield* transactionRepository.updateById(transaction.id, {
                                externalId: convertedIdOf(transaction.externalId),
                                operatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(convertedAt))
                            });
                        }

                        for (const entry of transaction.entries) {
                            if (isLegacy(entry.externalId)) {
                                earliestConvertedAt = Math.min(
                                    earliestConvertedAt,
                                    splitLegacy(entry.externalId).correctedSeconds * millisecondsPerSecond
                                );
                                yield* transactionEntryRepository.updateById(entry.id, { externalId: convertedIdOf(entry.externalId) });
                            }
                        }
                    }

                    return earliestConvertedAt;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(InzhurLegacyExternalIdService, InzhurLegacyExternalIdService.make).pipe(
        Layer.provide([TransactionEntryRepository.layer, TransactionRepository.layer])
    );
}
