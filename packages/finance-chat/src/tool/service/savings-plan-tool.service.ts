import { convertToMicroUnits } from '@budgie/contracts';
import { addMonths } from 'date-fns/addMonths';
import { format } from 'date-fns/format';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceBalanceQuery } from '../../query/service/finance-balance-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_VALUE
} from '../constant/finance-tool-text.constant';
import { PositiveNumberArgumentSchema } from '../constant/positive-number-argument-schema.constant';
import { SAVINGS_ACCOUNT_TYPES } from '../constant/savings-account-types.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';

export class SavingsPlanTool extends Context.Service<SavingsPlanTool>()('@budgie/finance-chat/SavingsPlanTool', {
    make: Effect.gen(function* () {
        const balanceQuery = yield* FinanceBalanceQuery;
        const toolContextService = yield* FinanceToolContextService;
        const maxMonths = 1200;
        const cent = convertToMicroUnits(0.01);
        const argumentsSchema = Schema.Struct({
            target: PositiveNumberArgumentSchema.annotate({ description: FINANCE_TOOL_ARGUMENT.TARGET }),
            monthly: Schema.optionalKey(PositiveNumberArgumentSchema.annotate({ description: FINANCE_TOOL_ARGUMENT.MONTHLY })),
            months: Schema.optionalKey(
                Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: maxMonths })).annotate({
                    description: FINANCE_TOOL_ARGUMENT.MONTHS
                })
            )
        });

        const requiredMonthly = (missing: number, months: number) => Math.ceil(missing / (cent * months)) * cent;

        const loadPlan = Effect.fnUntraced(function* (
            args: typeof argumentsSchema.Type,
            missing: number,
            context: FinanceToolContextInterface
        ) {
            if (missing === 0) {
                return { fields: [], note: null };
            }

            const deadline = isDefined(args.months)
                ? [
                      { key: 'deadline_months', value: String(args.months) },
                      { key: 'required_per_month', value: context.formatPlanAmount(requiredMonthly(missing, args.months)) }
                  ]
                : [];

            if (isDefined(args.months) && !isDefined(args.monthly)) {
                return { fields: deadline, note: null };
            }

            const specified = isDefined(args.monthly) ? convertToMicroUnits(args.monthly) : null;
            const runway = isDefined(specified) ? null : yield* balanceQuery.runway(context.instrumentId, context.isRunwayCryptoIncluded);

            if (isDefined(runway) && !runway.isValued) {
                return null;
            }

            if (isDefined(runway) && !runway.hasEnoughHistory) {
                return { fields: [], note: FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY };
            }

            const monthly = specified ?? Math.floor((runway?.computation.net ?? 0) / cent) * cent;

            if (!isPositiveNumber(monthly)) {
                return { fields: [], note: FINANCE_TOOL_NOTE.NOTHING_LEFT_TO_SAVE };
            }

            const months = Math.ceil(missing / monthly);

            return {
                fields: [
                    { key: 'saved_per_month', value: context.formatPlanAmount(monthly) },
                    ...deadline,
                    ...(isDefined(args.months)
                        ? [{ key: 'meets_deadline', value: months <= args.months ? FINANCE_TOOL_VALUE.YES : 'no' }]
                        : []),
                    ...(months > maxMonths
                        ? [{ key: 'months_needed', value: FINANCE_TOOL_VALUE.OVER_CENTURY }]
                        : [
                              { key: 'months_needed', value: String(months) },
                              { key: 'reached_in', value: format(addMonths(context.now, months), 'yyyy-MM') }
                          ])
                ],
                note: isDefined(runway) ? FINANCE_TOOL_NOTE.ASSUMES_SAVING_SURPLUS : null
            };
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.SAVINGS_PLAN,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.SAVINGS_PLAN],
            argumentsSchema,
            Effect.fn('SavingsPlanTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const accounts = yield* balanceQuery.accounts(context.instrumentId);
                const savings = accounts.filter(
                    account => account.isActive && !account.isSharedByOther && SAVINGS_ACCOUNT_TYPES.includes(account.type)
                );

                if (savings.some(account => account.balance !== 0 && !account.isValued)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const saved = savings.reduce((sum, account) => sum + account.convertedBalance, 0);
                const target = convertToMicroUnits(args.target);
                const missing = Math.max(target - saved, 0);
                const plan = yield* loadPlan(args, missing, context);
                if (!isDefined(plan)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'target', value: context.formatPlanAmount(target) },
                        { key: 'saved_now', value: context.formatPlanAmount(saved) },
                        { key: 'missing', value: missing === 0 ? FINANCE_TOOL_VALUE.TARGET_REACHED : context.formatPlanAmount(missing) },
                        ...plan.fields
                    ],
                    rows: [],
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: plan.note,
                    visual: null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(SavingsPlanTool, SavingsPlanTool.make).pipe(Layer.provide(FinanceToolContextService.layer));
}
