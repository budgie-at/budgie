import {
    DebtEventAssociationEnum,
    DebtEventDirectionEnum,
    TransactionAssociationEnum,
    TransactionTypeEnum,
    isNegativeAdjustmentTransaction,
    isPositiveAdjustmentTransaction
} from '@budgie/contracts';
import { getTransactionCategoryEntries } from '@budgie/ledger';
import { useLingui } from '@lingui/react/macro';
import { useContext } from 'react';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { getAccountDisplayTitle } from '../../account/utils/get-account-display-title.util';
import { StatisticsCategoryIdsContext } from '../context/statistics-category-ids.context';
import { TransactionAccountTitlePrefixContext } from '../context/transaction-account-title-prefix.context';
import { getTransactionDisplayTitle } from '../utils/get-transaction-display-title.util';
import { isOneSidedTransfer } from '../utils/is-one-sided-transfer.util';
import { isUncategorizedTransaction } from '../utils/is-uncategorized-transaction.util';
import { stripTransactionAccountTitlePrefix } from '../utils/strip-transaction-account-title-prefix.util';

import { useFundTradeLabel } from './use-fund-trade-label.hook';
import { useTransactionFeeLabel } from './use-transaction-fee-label.hook';

import type { TransactionCounterpartyInterface } from '../interface/transaction-counterparty.interface';
import type { TransactionSubtitleSegmentsInterface } from '../interface/transaction-subtitle-segments.interface';
import type { AccountEntityInterface, TransactionWithRelationsEntityInterface } from '@budgie/contracts';

const getTransactionCounterparty = (
    transaction: Pick<
        TransactionWithRelationsEntityInterface,
        | 'type'
        | 'fromAccountId'
        | 'toAccountId'
        | 'title'
        | 'comment'
        | TransactionAssociationEnum.FROM_ACCOUNT
        | TransactionAssociationEnum.TO_ACCOUNT
        | TransactionAssociationEnum.DEBT_EVENTS
    >,
    accountId: number | null,
    privateAccountTitle: string
): TransactionCounterpartyInterface | null => {
    const debtAccount = transaction.debtEvents.at(0)?.[DebtEventAssociationEnum.DEBT_ACCOUNT];
    const moneyAccount = transaction.fromAccount ?? transaction.toAccount;
    const displayTitle = getTransactionDisplayTitle(transaction);
    const getVisibleTitle = (account: Pick<AccountEntityInterface, 'id' | 'title' | 'externalId'>) =>
        account.id === accountId || displayTitle.toLowerCase().includes(account.title.toLowerCase())
            ? null
            : getAccountDisplayTitle(account);
    const toCounterparty = (
        source: Pick<AccountEntityInterface, 'id' | 'title' | 'externalId'>,
        destination: Pick<AccountEntityInterface, 'id' | 'title' | 'externalId'>
    ): TransactionCounterpartyInterface | null => {
        const sourceTitle = getVisibleTitle(source);
        const destinationTitle = getVisibleTitle(destination);

        return isDefined(sourceTitle) || isDefined(destinationTitle) ? { source: sourceTitle, destination: destinationTitle } : null;
    };

    if (isDefined(debtAccount) && isDefined(moneyAccount)) {
        const isIncome = transaction.type === TransactionTypeEnum.INCOME;

        return isIncome ? toCounterparty(debtAccount, moneyAccount) : toCounterparty(moneyAccount, debtAccount);
    }

    if (isDefined(transaction.fromAccount) && isDefined(transaction.toAccount)) {
        return toCounterparty(transaction.fromAccount, transaction.toAccount);
    }

    if (isOneSidedTransfer(transaction) && isDefined(moneyAccount)) {
        const ownTitle = getVisibleTitle(moneyAccount);

        return isDefined(transaction.fromAccount)
            ? { source: ownTitle, destination: privateAccountTitle }
            : { source: privateAccountTitle, destination: ownTitle };
    }

    return null;
};

const getAccountContext = (
    transaction: Pick<
        TransactionWithRelationsEntityInterface,
        TransactionAssociationEnum.FROM_ACCOUNT | TransactionAssociationEnum.TO_ACCOUNT | TransactionAssociationEnum.DEBT_EVENTS
    >,
    accountId: number | null,
    displayTitle: string
) => {
    const debtEvent = transaction.debtEvents.at(0);
    const moneyAccount = transaction.fromAccount ?? transaction.toAccount;
    const repaidDebtAccount =
        debtEvent?.direction === DebtEventDirectionEnum.CLOSE ? debtEvent[DebtEventAssociationEnum.DEBT_ACCOUNT] : null;
    const isRepaidDebtTitleVisible =
        isDefined(repaidDebtAccount) && repaidDebtAccount.id !== accountId && !displayTitle.includes(repaidDebtAccount.title);

    return {
        repaidDebtAccount,
        repaidDebtTitle: isRepaidDebtTitleVisible ? getAccountDisplayTitle(repaidDebtAccount) : null,
        moneyAccountTitle: !isDefined(moneyAccount) || moneyAccount.id === accountId ? null : getAccountDisplayTitle(moneyAccount)
    };
};

export const useTransactionSubtitleSegments = (
    transaction: TransactionWithRelationsEntityInterface,
    accountId: number | null
): TransactionSubtitleSegmentsInterface => {
    const { t } = useLingui();
    const feeLabel = useTransactionFeeLabel(transaction);
    const scopedCategoryIds = useContext(StatisticsCategoryIdsContext);
    const accountTitlePrefix = useContext(TransactionAccountTitlePrefixContext);
    const fundTradeLabel = useFundTradeLabel(transaction, accountId);

    const counterparty = getTransactionCounterparty(transaction, isDefined(accountTitlePrefix) ? null : accountId, t`Private account`);
    const displayTitle = getTransactionDisplayTitle(transaction);
    const [source, destination] = [counterparty?.source, counterparty?.destination].map(title =>
        stripTransactionAccountTitlePrefix(title, accountTitlePrefix)
    );
    const categories =
        transaction.type === TransactionTypeEnum.TRANSFER
            ? []
            : getTransactionCategoryEntries(transaction.entries)
                  .map(entry => entry.category)
                  .filter(isDefined);
    const unscopedCategoryLabels = categories
        .filter(category => !(scopedCategoryIds?.length === 1 && scopedCategoryIds.includes(category.id)))
        .map(category => category.title);
    const counterpartyLabel = [
        fundTradeLabel,
        isNotEmptyString(source) && isNotEmptyString(destination) ? t`From ${source} to ${destination}` : null,
        isNotEmptyString(destination) ? t`To ${destination}` : null,
        isNotEmptyString(source) ? t`From ${source}` : null
    ]
        .filter(isNotEmptyString)
        .find(label => label.toLowerCase() !== displayTitle.toLowerCase());
    const { repaidDebtAccount, repaidDebtTitle, moneyAccountTitle } = getAccountContext(transaction, accountId, displayTitle);

    const { relationSegments, ownAccountTitle } = isDefined(repaidDebtAccount)
        ? {
              relationSegments: [t`Repayment`, stripTransactionAccountTitlePrefix(repaidDebtTitle, accountTitlePrefix)],
              ownAccountTitle: moneyAccountTitle
          }
        : {
              relationSegments: [
                  counterpartyLabel ?? (transaction.type === TransactionTypeEnum.TRANSFER ? t`Transfer` : unscopedCategoryLabels.join(', '))
              ],
              ownAccountTitle: isDefined(counterparty) ? null : moneyAccountTitle
          };

    return {
        segments: [
            (isPositiveAdjustmentTransaction(transaction) || isNegativeAdjustmentTransaction(transaction)) &&
            !isDefined(fundTradeLabel) &&
            !isNotEmptyString(transaction.title)
                ? t`Manual adjustment`
                : null,
            isUncategorizedTransaction(transaction) ? t`Uncategorized` : null,
            ...relationSegments
        ].filter(isNotEmptyString),
        feeLabel,
        accountTitle: isDefined(fundTradeLabel) ? null : stripTransactionAccountTitlePrefix(ownAccountTitle, accountTitlePrefix),
        categoryLabel: !isDefined(counterparty) && categories.length === 1 ? (categories.at(0)?.title ?? null) : null,
        relationLabel:
            relationSegments.filter(isNotEmptyString).at(-1) ?? (isUncategorizedTransaction(transaction) ? t`Uncategorized` : null),
        categoryTitles: categories.map(category => category.title).join(', '),
        counterpartySource: source,
        counterpartyDestination: destination
    };
};
