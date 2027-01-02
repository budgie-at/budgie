import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceBalanceQuery } from '../../query/service/finance-balance-query.service';
import {
    FINANCE_TOOL_ACCOUNT_FLAG,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_FLAG_SEPARATOR,
    FINANCE_TOOL_NOTE
} from '../constant/finance-tool-text.constant';
import { buildAssetTotals } from '../utils/build-asset-totals.util';

import { FinanceChatHostConfig } from './finance-chat-host-config.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { BalanceAccountInterface } from '@budgie/contracts';

export class AccountBalancesTool extends Context.Service<AccountBalancesTool>()('@budgie/finance-chat/AccountBalancesTool', {
    make: Effect.gen(function* () {
        const balanceQuery = yield* FinanceBalanceQuery;
        const { observeTool } = yield* FinanceChatHostConfig;
        const toolContextService = yield* FinanceToolContextService;

        const buildRow = (account: BalanceAccountInterface, context: FinanceToolContextInterface) => {
            const flags = [
                !account.isActive && FINANCE_TOOL_ACCOUNT_FLAG.INACTIVE,
                !account.includeInNetWorth && FINANCE_TOOL_ACCOUNT_FLAG.EXCLUDED_FROM_NET_WORTH,
                account.isSharedByOther && FINANCE_TOOL_ACCOUNT_FLAG.SHARED,
                !account.isValued && FINANCE_TOOL_ACCOUNT_FLAG.NOT_VALUED
            ].filter(isNotEmptyString);
            const isForeign = account.instrument.id !== context.instrumentId;

            return [
                { key: 'name', value: account.title },
                { key: 'balance', value: context.formatAmount(account.balance, account.instrument.symbol, account.instrument.type) },
                ...(isForeign && account.isValued ? [{ key: 'inBase', value: context.formatAmount(account.convertedBalance) }] : []),
                ...(isNotEmptyArray(flags) ? [{ key: 'flags', value: flags.join(FINANCE_TOOL_FLAG_SEPARATOR) }] : []),
                ...(isDefined(account.debtOutstanding)
                    ? [
                          {
                              key: 'debt_outstanding',
                              value: context.formatAmount(
                                  account.debtOutstanding.amount,
                                  account.instrument.symbol,
                                  account.instrument.type
                              )
                          }
                      ]
                    : [])
            ];
        };

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.ACCOUNT_BALANCES,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.ACCOUNT_BALANCES],
            Schema.Struct({}),
            Effect.fn('AccountBalancesTool.run')(function* () {
                const context = yield* toolContextService.load();
                const [accounts, netWorth] = yield* Effect.all(
                    [balanceQuery.accounts(context.instrumentId), balanceQuery.netWorth(context.instrumentId)],
                    { concurrency: 'unbounded' }
                );
                const missingRate = accounts.some(
                    account => account.includeInNetWorth && !account.isSharedByOther && account.balance !== 0 && !account.isValued
                );
                const sortedAccounts = [...accounts].sort(
                    (first, second) =>
                        Number(second.isActive) - Number(first.isActive) ||
                        Math.abs(second.convertedBalance) - Math.abs(first.convertedBalance)
                );
                const result: FinanceToolResultInterface = {
                    summary: [
                        ...(missingRate ? [] : [{ key: 'net_worth', value: context.formatAmount(netWorth) }]),
                        ...(isNotEmptyArray(accounts) ? buildAssetTotals(accounts, context) : [])
                    ],
                    rows: sortedAccounts.map(account => buildRow(account, context)),
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: isNotEmptyArray(accounts) ? null : FINANCE_TOOL_NOTE.NO_ACCOUNTS,
                    visual: null,
                    ...(isDefined(observeTool) &&
                        !missingRate && {
                            balanceSnapshot: {
                                now: context.now,
                                currencyCode: context.currencyCode,
                                language: context.language,
                                accounts,
                                netWorth
                            }
                        })
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(AccountBalancesTool, AccountBalancesTool.make).pipe(
        Layer.provide(FinanceToolContextService.layer)
    );
}
