import { isDefined } from '@rnw-community/shared';

import { TransactionConsolidationTypeEnum } from '../enum/transaction-consolidation-type.enum';

import type { TransactionEntityInterface } from '../entity/transaction-entity.interface';

export const isPreExistingCanonical = (
    transaction: Pick<TransactionEntityInterface, 'consolidationType' | 'externalId' | 'externalSource'>
): boolean =>
    transaction.consolidationType === TransactionConsolidationTypeEnum.REFUND ||
    transaction.consolidationType === TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE ||
    isDefined(transaction.externalId) ||
    isDefined(transaction.externalSource);
