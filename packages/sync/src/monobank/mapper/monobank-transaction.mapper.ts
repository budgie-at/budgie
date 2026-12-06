import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { SyncProviderEnum } from '../../core/enum/sync-provider.enum';
import { SyncTransactionTypeEnum } from '../../core/enum/sync-transaction-type.enum';
import { MONOBANK_BALANCE_DIVISOR } from '../constant/monobank-balance-divisor.constant';

import { monobankCurrencyCodeMapper } from './monobank-currency-code.mapper';

import type { SyncTransactionInterface } from '../../core/interface/sync-transaction.interface';
import type { MonobankStatementItemApiInterface } from '../interface/monobank-statement-api.schema';

const ZERO_DECIMAL_CURRENCY_CODES: ReadonlySet<string> = new Set(['JPY']);

const getTransactionType = (amount: number): SyncTransactionTypeEnum =>
    isPositiveNumber(amount) ? SyncTransactionTypeEnum.INCOME : SyncTransactionTypeEnum.EXPENSE;

const getOperationAmount = (operationAmount: number | null | undefined, currencyCode: number): number => {
    if (!isDefined(operationAmount)) {
        return 0;
    }

    return ZERO_DECIMAL_CURRENCY_CODES.has(monobankCurrencyCodeMapper(currencyCode))
        ? operationAmount
        : operationAmount / MONOBANK_BALANCE_DIVISOR;
};

export const monobankTransactionMapper = (transaction: MonobankStatementItemApiInterface, accountId: string): SyncTransactionInterface => {
    const mcc = transaction.mcc ?? 0;
    const { operationAmount } = transaction;
    const commissionRate = transaction.commissionRate ?? 0;

    return {
        accountId,
        id: transaction.id,
        provider: SyncProviderEnum.MONOBANK,
        time: transaction.time,
        description: transaction.description ?? '',
        mcc,
        originalMcc: transaction.originalMcc ?? mcc,
        amount: transaction.amount / MONOBANK_BALANCE_DIVISOR,
        operationAmount: getOperationAmount(operationAmount, transaction.currencyCode),
        currencyCode: transaction.currencyCode,
        ...(isDefined(operationAmount) && { operationCurrencyCode: transaction.currencyCode }),
        commissionRate: commissionRate / MONOBANK_BALANCE_DIVISOR,
        cashbackAmount: (transaction.cashbackAmount ?? 0) / MONOBANK_BALANCE_DIVISOR,
        balance: transaction.balance / MONOBANK_BALANCE_DIVISOR,
        hold: transaction.hold ?? false,
        type: getTransactionType(transaction.amount),
        feeAmount: Math.abs(commissionRate) / MONOBANK_BALANCE_DIVISOR,
        ...(isDefined(transaction.receiptId) && { receiptId: transaction.receiptId }),
        ...(isDefined(transaction.invoiceId) && { invoiceId: transaction.invoiceId }),
        ...(isDefined(transaction.counterEdrpou) && { counterEdrpou: transaction.counterEdrpou }),
        ...(isDefined(transaction.counterIban) && { counterIban: transaction.counterIban }),
        ...(isDefined(transaction.counterName) && { counterName: transaction.counterName }),
        ...(isDefined(transaction.comment) && { comment: transaction.comment })
    };
};
