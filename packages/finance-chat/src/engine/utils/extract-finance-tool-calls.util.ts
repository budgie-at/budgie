import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isNotEmptyString, isString } from '@rnw-community/shared';

import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

import { normalizeFinanceToolName } from './normalize-finance-tool-name.util';
import { scanBalancedJsonObjects } from './scan-balanced-json-objects.util';
import { stripFinanceChatThinking } from './strip-finance-chat-thinking.util';

import type { ExtractedFinanceToolCallInterface } from '../interface/extracted-finance-tool-call.interface';

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));
const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown));

const formatArgumentsJson = (value: unknown): string => {
    if (!isDefined(value)) {
        return '{}';
    }

    if (isString(value)) {
        return isNotEmptyString(value.trim()) ? value.trim() : '{}';
    }

    return Option.getOrElse(encodeJson(value), () => '{}');
};

const unwrapToolCallRecord = (record: Record<string, unknown>): Record<string, unknown> => {
    if (isPlainRecord(record['function'])) {
        return record['function'];
    }

    if (isPlainRecord(record['tool_call'])) {
        return record['tool_call'];
    }

    return record;
};

const parseToolCallCandidate = (
    rawObject: string,
    canonicalByKey: ReadonlyMap<string, string>
): ExtractedFinanceToolCallInterface | null => {
    const decoded = decodeJson(rawObject);

    if (Option.isNone(decoded) || !isPlainRecord(decoded.value)) {
        return null;
    }

    const record = unwrapToolCallRecord(decoded.value);

    if (!isString(record['name'])) {
        return null;
    }

    const canonicalName = canonicalByKey.get(normalizeFinanceToolName(record['name']));

    if (!isDefined(canonicalName)) {
        return null;
    }

    const rawArguments = isDefined(record['arguments']) ? record['arguments'] : record['parameters'];

    return {
        name: canonicalName,
        argumentsJson: formatArgumentsJson(rawArguments)
    };
};

export const extractFinanceToolCalls = (text: string, allowedToolNames: Iterable<string>): readonly ExtractedFinanceToolCallInterface[] => {
    const canonicalByKey = new Map<string, string>();

    for (const toolName of allowedToolNames) {
        canonicalByKey.set(normalizeFinanceToolName(toolName), toolName);
    }

    const stripped = stripFinanceChatThinking(text).trim();
    const jsonObjects = scanBalancedJsonObjects(stripped);
    const jsonCalls = jsonObjects.map(candidate => parseToolCallCandidate(candidate, canonicalByKey)).filter(isDefined);

    if (isNotEmptyArray(jsonCalls)) {
        return jsonCalls;
    }

    const argumentsJson = jsonObjects.at(0) ?? '{}';
    const writtenName = canonicalByKey.get(normalizeFinanceToolName(stripped.replace(argumentsJson, '')));

    return isDefined(writtenName) ? [{ name: writtenName, argumentsJson }] : [];
};
