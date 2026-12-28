import { isDefined } from '@rnw-community/shared';

export const pendingContextParams = (limit: number, transactionIds?: readonly number[]) =>
    isDefined(transactionIds) ? [JSON.stringify(transactionIds)] : [limit];
