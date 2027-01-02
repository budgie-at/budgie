import { deepStrictEqual, ok } from 'node:assert/strict';
import { cpus } from 'node:os';

import { LanguageEnum, TransactionEntityTable } from '@budgie/contracts';
import {
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatToolEnum,
    FinanceInsightKindEnum,
    estimateFinanceChatTokens,
    financeToolsetLayer
} from '@budgie/finance-chat';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import { financeToolTestLayer, testDb } from '../../harness';

import { makeReplayCases } from './finance-replay-cases';
import { scoreReplay } from './score-finance-replay';

import type { ReplayCase } from './finance-replay-cases';
import type { FinanceChatProfileInterface } from '@budgie/finance-chat';

type History = Parameters<typeof FinanceChatService.Service.ask>[0]['history'];

export const replayLayer = (profile: FinanceChatProfileInterface, calls: Ref.Ref<number>) => {
    const model = Layer.succeed(FinanceChatModel, {
        profile: Effect.succeed(profile),
        countTokens: text => Effect.succeed(estimateFinanceChatTokens(text)),
        respond: () => Stream.fromEffectDrain(Ref.update(calls, count => count + 1))
    });

    return financeToolTestLayer(FinanceChatService.layer.pipe(Layer.provide([model, financeToolsetLayer])));
};

const replayTurn = Effect.fnUntraced(function* (item: ReplayCase, history: History, calls: Ref.Ref<number>) {
    const service = yield* FinanceChatService;
    const { question, language } = item;
    yield* Ref.set(calls, 0);
    const start = performance.now();
    const response = yield* Effect.exit(
        Stream.runCollect(service.ask({ question, language, history, today: '2026-06-15', baseCurrency: 'EUR' }))
    );
    const elapsed = performance.now() - start;
    const generated = yield* Ref.get(calls);

    if (Exit.isFailure(response)) {
        return { check: Exit.failCause(response.cause), elapsed, generated };
    }

    const events = response.value;
    const final = events.at(-1);
    const check = yield* Effect.exit(
        Effect.sync((): History => {
            if (item.intent === 'handoff') {
                deepStrictEqual(generated, 1);
                deepStrictEqual(events, [{ type: FinanceChatEventEnum.ANSWER_FALLBACK }]);

                return [];
            }

            deepStrictEqual(generated, 0, 'Unexpected model invocation');
            ok(final?.type === FinanceChatEventEnum.ANSWER_DONE, 'Missing final answer');
            if (item.intent === 'clarify') {
                deepStrictEqual(events, [final]);
            } else {
                const source = final.sources.at(0);
                const tool = item.intent === 'identity' ? FinanceChatToolEnum.SPENDING_SUMMARY : source?.tool;
                const insightKind = item.intent === 'identity' ? FinanceInsightKindEnum.CUT : source?.insightKind;

                deepStrictEqual(events, [
                    { type: FinanceChatEventEnum.TOOL_STARTED, tool, ...(isDefined(insightKind) && { insightKind }) },
                    { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: final.text },
                    final
                ]);
            }
            scoreReplay(item, final.text, final.sources);
            ok(!('after' in item) || history.length > 0, 'Missing verified predecessor');
            const source = final.sources.at(0);

            return [
                ...history,
                isDefined(source?.insightScope)
                    ? { question, insightScope: source.insightScope }
                    : { question, spendingScope: source?.spendingScope }
            ];
        })
    );

    return { check, elapsed, generated };
});

const routes = {
    merchant: 'ordinary',
    largest: 'ordinary',
    compare: 'ordinary',
    change: 'insight',
    notable: 'insight',
    cut: 'insight',
    history: 'insight',
    clarify: 'safety',
    identity: 'safety',
    handoff: 'handoff'
} as const satisfies Record<ReplayCase['intent'], string>;

const timings = (samples: readonly number[]) => {
    const sorted = samples.slice(1).sort((first, second) => first - second);
    const percentile = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1]?.toFixed(2);

    return { firstMs: samples.at(0)?.toFixed(2), warmCount: sorted.length, medianMs: percentile(0.5), p95Ms: percentile(0.95) };
};

const score = (samples: readonly { readonly passed: boolean }[]) => `${samples.filter(sample => sample.passed).length}/${samples.length}`;
const encodeReportJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const runReplay = Effect.fnUntraced(function* (name: string, calls: Ref.Ref<number>) {
    const languages = [LanguageEnum.EN, ...Object.values(LanguageEnum).filter(language => language !== LanguageEnum.EN)];
    const questions = languages.flatMap(makeReplayCases);
    const scenarios = new Set(questions.map(item => item.id.slice(3))).size;
    const normalized = questions.map(({ question }) =>
        question
            .normalize('NFKC')
            .toLowerCase()
            .replaceAll(/[\p{P}\p{Z}\s]/gu, '')
    );
    const distinct = new Set(normalized).size;

    deepStrictEqual(distinct, questions.length);
    ok(distinct >= 500);
    deepStrictEqual(questions.length, scenarios * languages.length);
    const transactions = yield* testDb.select({ id: TransactionEntityTable.id }).from(TransactionEntityTable);
    const histories = new Map<string, History>();
    const failures: string[] = [];
    const results = yield* Effect.forEach(questions, item =>
        Effect.gen(function* () {
            const history = 'after' in item ? (histories.get(item.after) ?? []) : [];
            const { check, elapsed, generated } = yield* replayTurn(item, history, calls);

            if (Exit.isSuccess(check)) {
                histories.set(item.question, check.value);
            } else {
                failures.push(`${item.id} ${item.question} ${Cause.pretty(check.cause).split('\n    at ')[0]}`);
            }

            return {
                language: item.language,
                intent: item.intent,
                route: routes[item.intent],
                elapsed,
                generated,
                passed: Exit.isSuccess(check)
            };
        })
    );

    const latency = new Map<string, number[]>();
    for (const result of results) {
        const route = result.generated > 0 ? 'scripted model' : result.route;
        const samples = latency.get(route) ?? [];
        samples.push(result.elapsed);
        latency.set(route, samples);
    }

    const scores = languages.map(language => {
        const samples = results.filter(result => result.language === language);
        const supported = samples.filter(sample => sample.route === 'ordinary' || sample.route === 'insight');
        const safety = samples.filter(sample => sample.route === 'safety');
        const byIntent = Object.keys(routes).map(intent => [intent, score(samples.filter(sample => sample.intent === intent))] as const);

        return { language, useful: score(supported), safety: score(safety), ...Object.fromEntries(byIntent) };
    });
    const report = {
        profile: name,
        distinct,
        scenarios,
        transactions: transactions.length,
        cpu: cpus().at(0)?.model,
        scores,
        latency: Object.fromEntries([...latency].map(([route, samples]) => [route, timings(samples)] as const))
    };
    const serialized = yield* encodeReportJson(report).pipe(Effect.orDie);

    process.stdout.write(`${serialized}\n`);

    return failures;
});
