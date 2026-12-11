import { ExternalSourceEnum, SyncApplyStateRepository, TransactionRepository, YIELD_TO_UI } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { extractEnableBankingCardMerchant } from '../utils/extract-enable-banking-card-merchant.util';

export class EnableBankingTitleRepairService extends Context.Service<EnableBankingTitleRepairService>()(
    '@budgie/sync/EnableBankingTitleRepairService',
    {
        make: Effect.gen(function* () {
            const transactionRepository = yield* TransactionRepository;
            const syncApplyStateRepository = yield* SyncApplyStateRepository;
            const batchSize = 200;
            const cardRemittancePrefix = 'POS';

            const buildUpdates = (candidates: readonly { readonly id: number; readonly comment: string }[]) =>
                candidates.flatMap(candidate => {
                    const merchant = extractEnableBankingCardMerchant(candidate.comment);

                    return isDefined(merchant) ? [{ id: candidate.id, comment: candidate.comment, title: merchant }] : [];
                });

            return {
                runOnce: Effect.fn('EnableBankingTitleRepairService.runOnce')(function* () {
                    let candidates = yield* transactionRepository.findCommentTitledCandidatesAfter(
                        ExternalSourceEnum.ENABLE_BANKING,
                        cardRemittancePrefix,
                        0,
                        batchSize
                    );

                    while (isNotEmptyArray(candidates)) {
                        const updates = buildUpdates(candidates);

                        if (isNotEmptyArray(updates)) {
                            yield* syncApplyStateRepository.withoutTriggers(transactionRepository.retitleCommentTitledBatch(updates));
                        }

                        yield* YIELD_TO_UI;
                        candidates = yield* transactionRepository.findCommentTitledCandidatesAfter(
                            ExternalSourceEnum.ENABLE_BANKING,
                            cardRemittancePrefix,
                            candidates[candidates.length - 1].id,
                            batchSize
                        );
                    }
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(EnableBankingTitleRepairService, EnableBankingTitleRepairService.make).pipe(
        Layer.provide([TransactionRepository.layer, SyncApplyStateRepository.layer])
    );
}
