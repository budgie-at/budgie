import { financeToolsetLayer } from '@app/finance-chat/layer/finance-toolset.layer';
import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatToolEnum
} from '@budgie/ai';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { TestLayer } from '../../harness';

import type { FinanceChatModelInterface, FinanceChatRequestInterface } from '@budgie/ai';

const requests: FinanceChatRequestInterface[] = [];

const capturingModel: FinanceChatModelInterface = {
    profile: Effect.succeed(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE),
    respond: request => {
        requests.push(request);

        return Stream.make({ type: FinanceChatEventEnum.ANSWER_DONE as const, text: 'ok' });
    },
    countTokens: text => Effect.succeed(Math.ceil(text.length / 3))
};

const serviceLayer = FinanceChatService.layer.pipe(Layer.provide([Layer.succeed(FinanceChatModel, capturingModel), financeToolsetLayer]));

const SUPPORTED_TYPES: ReadonlySet<string> = new Set(['object', 'string', 'number', 'integer', 'boolean', 'array']);
const SUPPORTED_KEYWORDS: ReadonlySet<string> = new Set([
    'type',
    'properties',
    'required',
    'items',
    'anyOf',
    'enum',
    'const',
    'description',
    'minimum',
    'maximum',
    'additionalProperties',
    'title',
    'pattern',
    'minLength'
]);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

const collectViolations = (node: unknown, path: string): readonly string[] => {
    if (!isRecord(node)) {
        return [`${path}: not an object`];
    }

    const keywordViolations = Object.keys(node)
        .filter(keyword => !SUPPORTED_KEYWORDS.has(keyword))
        .map(keyword => `${path}: unsupported keyword ${keyword}`);
    const closedViolations =
        node['additionalProperties'] === undefined || node['additionalProperties'] === false ? [] : [`${path}: open additionalProperties`];
    const violations = [...keywordViolations, ...closedViolations];
    const { anyOf } = node;

    if (Array.isArray(anyOf)) {
        return [...violations, ...anyOf.flatMap((branch, index) => collectViolations(branch, `${path}.anyOf[${index}]`))];
    }

    if (typeof node['const'] === 'string' || isStringArray(node['enum'])) {
        return violations;
    }

    const { type } = node;

    if (typeof type !== 'string' || !SUPPORTED_TYPES.has(type)) {
        return [...violations, `${path}: unsupported type ${JSON.stringify(type)}`];
    }

    if (type === 'array') {
        return [...violations, ...collectViolations(node['items'], `${path}.items`)];
    }

    if (type === 'object') {
        const properties = isRecord(node['properties']) ? node['properties'] : {};

        return [...violations, ...Object.entries(properties).flatMap(([name, property]) => collectViolations(property, `${path}.${name}`))];
    }

    return violations;
};

describe('Apple tool schema subset', () => {
    it.effect('keeps every real finance tool schema inside what the Swift converter supports', () =>
        Effect.gen(function* () {
            requests.length = 0;
            const service = yield* FinanceChatService;

            yield* Stream.runCollect(service.ask({ history: [], question: 'q', today: '2026-06-15', baseCurrency: 'EUR' }));

            const [request] = requests;

            expect(request.tools.map(({ name }) => name)).toEqual(Object.values(FinanceChatToolEnum));
            expect(request.tools.flatMap(tool => collectViolations(tool.parameters, tool.name))).toEqual([]);
        }).pipe(Effect.provide(Layer.merge(serviceLayer, TestLayer)))
    );

    it('rejects schemas outside the subset so the guard itself is proven', () => {
        expect(collectViolations({ type: 'object', properties: { value: { $ref: '#/definitions/x' } } }, 'probe')).toEqual([
            'probe.value: unsupported keyword $ref',
            'probe.value: unsupported type undefined'
        ]);
        expect(collectViolations({ type: 'object', properties: { value: { allOf: [{ type: 'string' }] } } }, 'probe')).toHaveLength(2);
        expect(collectViolations({ type: 'object', properties: { value: { oneOf: [] } } }, 'probe')).toHaveLength(2);
        expect(collectViolations({ type: 'string', not: { type: 'null' } }, 'probe')).toEqual(['probe: unsupported keyword not']);
        expect(collectViolations({ type: 'object', $defs: {} }, 'probe')).toEqual(['probe: unsupported keyword $defs']);
        expect(collectViolations({ type: 'object', additionalProperties: true }, 'probe')).toEqual(['probe: open additionalProperties']);
        expect(collectViolations({ type: ['string', 'null'] }, 'probe')).toEqual(['probe: unsupported type ["string","null"]']);
    });
});
