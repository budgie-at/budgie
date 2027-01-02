import { convertFromMicroUnits } from '@budgie/contracts';
import { format } from 'date-fns/format';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isString } from '@rnw-community/shared';

import { FinanceEngineNative } from './finance-engine-native.service';

import type { FinanceToolObservationInterface } from '@budgie/finance-chat';

export class FinanceEngineService extends Context.Service<FinanceEngineService>()('@budgie/app/FinanceEngineService', {
    make: Effect.gen(function* () {
        const runTool = yield* FinanceEngineNative;
        const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
        const outcome = Schema.Union([
            Schema.Struct({ tool: Schema.String, rejection: Schema.String }),
            Schema.Struct({ tool: Schema.String, accepted: Schema.Literal(true) }),
            Schema.Struct({
                tool: Schema.String,
                aggregation: Schema.String,
                currency: Schema.String,
                asOf: Schema.String,
                accounts: Schema.Array(Schema.String),
                resolvedPeriod: Schema.NullOr(Schema.String),
                periods: Schema.Array(Schema.Unknown),
                names: Schema.Array(Schema.String),
                net_worth_minor: Schema.Int
            })
        ]);
        const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(outcome), { onExcessProperty: 'error' });
        const equivalent = Schema.toEquivalence(outcome);
        const minorUnits = (amount: number) => Math.round(convertFromMicroUnits(amount) * 100);

        return {
            compareTool: Effect.fn('FinanceEngineService.compareTool')(function* (observation: FinanceToolObservationInterface) {
                const { tool, input, question, today, baseCurrency, baseCurrencySymbol, insight, result } = observation;
                const snapshot = isString(result) ? null : result.balanceSnapshot;
                const accounts = (snapshot?.accounts ?? []).map((account, index) => ({
                    name: String(index),
                    type: account.type.toLowerCase(),
                    active: account.isActive,
                    owned: !account.isSharedByOther,
                    in_net_worth: account.includeInNetWorth,
                    balance_minor: minorUnits(account.convertedBalance)
                }));
                const request = yield* encode({
                    action: { tool, ...input },
                    context: { question, baseCurrency, baseCurrencySymbol: baseCurrencySymbol ?? null, clock: today, insight },
                    household: { id: 'shadow', locale: snapshot?.language, accounts, transactions: [], budgets: [], recurring: [] }
                });
                const actual = yield* runTool(request).pipe(Effect.flatMap(decode));

                if (isString(result)) {
                    return equivalent(actual, { tool, rejection: result });
                }

                return (
                    isDefined(snapshot) &&
                    !isDefined(result.spendingScope) &&
                    !isDefined(result.insightScope) &&
                    equivalent(actual, {
                        tool,
                        aggregation: 'NET_WORTH',
                        currency: snapshot.currencyCode,
                        asOf: format(snapshot.now, 'yyyy-MM-dd'),
                        accounts: accounts.filter(account => account.owned && account.in_net_worth).map(account => account.name),
                        resolvedPeriod: result.resolvedPeriod,
                        periods: result.periods,
                        names: result.resolvedNames,
                        net_worth_minor: minorUnits(snapshot.netWorth)
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceEngineService, FinanceEngineService.make);
}
