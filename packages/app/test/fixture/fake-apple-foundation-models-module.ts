import { isDefined } from '@rnw-community/shared';

import { AppleAvailabilityStatusEnum } from '../../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleEventTypeEnum } from '../../modules/apple-foundation-models/src/apple-event-type.enum';

import type { AppleAvailabilityType } from '../../modules/apple-foundation-models/src/apple-availability.type';
import type { AppleEventType } from '../../modules/apple-foundation-models/src/apple-event.type';
import type { AppleFoundationModelsClientInterface } from '../../modules/apple-foundation-models/src/apple-foundation-models-client.interface';
import type { AppleStartRequestInterface } from '../../modules/apple-foundation-models/src/apple-start-request.interface';

type DistributiveOmitType<Value, Key extends PropertyKey> = Value extends unknown ? Omit<Value, Key> : never;

export type FakeAppleEventInputType = DistributiveOmitType<AppleEventType, 'requestId'>;

export interface FakeAppleToolResultInterface {
    readonly callId: string;
    readonly result: string;
}

export interface FakeAppleScriptApiInterface {
    readonly emit: (event: FakeAppleEventInputType) => void;
    readonly emitForOtherRequest: (event: FakeAppleEventInputType) => void;
    readonly nextToolResult: () => Promise<FakeAppleToolResultInterface>;
    readonly waitForCancel: () => Promise<void>;
}

export type FakeAppleScriptType = (api: FakeAppleScriptApiInterface) => Promise<void>;

export interface FakeAppleConfigurationInterface {
    readonly availability?: AppleAvailabilityType;
    readonly supportedLocales?: readonly string[];
    readonly tokenCount?: number | null;
    readonly isTokenCountRejected?: boolean;
    readonly script?: FakeAppleScriptType;
    readonly emitOnStart?: () => FakeAppleEventInputType | null;
}

interface FakeAppleStateInterface {
    availability: AppleAvailabilityType;
    supportedLocales: readonly string[];
    tokenCount: number | null;
    isTokenCountRejected: boolean;
    script: FakeAppleScriptType;
    emitOnStart: () => FakeAppleEventInputType | null;
    activeRequestId: string;
}

const DEFAULT_AVAILABILITY: AppleAvailabilityType = { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 4096 };

const DEFAULT_SCRIPT: FakeAppleScriptType = api => {
    api.emit({ type: AppleEventTypeEnum.DONE, text: 'ok' });

    return Promise.resolve();
};

const createFakeAppleFoundationModelsModule = () => {
    const listeners = new Set<(event: AppleEventType) => void>();
    const starts: AppleStartRequestInterface[] = [];
    const resolvedToolCalls: FakeAppleToolResultInterface[] = [];
    const toolResultWaiters: ((result: FakeAppleToolResultInterface) => void)[] = [];
    const cancelWaiters: (() => void)[] = [];
    const cancelledRequestIds: string[] = [];
    const scriptFailures: unknown[] = [];
    const state: FakeAppleStateInterface = {
        availability: DEFAULT_AVAILABILITY,
        supportedLocales: ['en'],
        tokenCount: 7,
        isTokenCountRejected: false,
        script: DEFAULT_SCRIPT,
        emitOnStart: () => null,
        activeRequestId: ''
    };

    const dispatch = (event: AppleEventType) => {
        listeners.forEach(listener => {
            listener(event);
        });
    };

    const api: FakeAppleScriptApiInterface = {
        emit: event => {
            dispatch({ ...event, requestId: state.activeRequestId });
        },
        emitForOtherRequest: event => {
            dispatch({ ...event, requestId: `${state.activeRequestId}-other` });
        },
        nextToolResult: () => {
            const { promise, resolve } = Promise.withResolvers<FakeAppleToolResultInterface>();

            toolResultWaiters.push(resolve);

            return promise;
        },
        waitForCancel: () => {
            const { promise, resolve } = Promise.withResolvers<void>();

            cancelWaiters.push(resolve);

            return promise;
        }
    };

    const module: AppleFoundationModelsClientInterface = {
        isCompiledWithFoundationModels: true,
        availability: () => state.availability,
        supportsLocale: locale => state.supportedLocales.includes(locale),
        tokenCount: () =>
            state.isTokenCountRejected ? Promise.reject(new Error('token count failed')) : Promise.resolve(state.tokenCount),
        start: request => {
            starts.push(request);
            state.activeRequestId = request.requestId;
            const startEvent = state.emitOnStart();

            if (isDefined(startEvent)) {
                api.emit(startEvent);
            }

            queueMicrotask(() => {
                state.script(api).catch((failure: unknown) => {
                    scriptFailures.push(failure);
                });
            });

            return Promise.resolve();
        },
        resolveToolCall: (callId, resultText) => {
            const result = { callId, result: resultText };

            resolvedToolCalls.push(result);
            toolResultWaiters.shift()?.(result);

            return Promise.resolve();
        },
        cancel: requestId => {
            cancelledRequestIds.push(requestId);
            cancelWaiters.splice(0).forEach(resolve => {
                resolve();
            });

            return Promise.resolve();
        },
        addListener: (_eventName, listener) => {
            listeners.add(listener);

            return {
                remove: () => {
                    listeners.delete(listener);
                }
            };
        }
    };

    const configure = (configuration: FakeAppleConfigurationInterface = {}) => {
        starts.length = 0;
        resolvedToolCalls.length = 0;
        toolResultWaiters.length = 0;
        cancelWaiters.length = 0;
        cancelledRequestIds.length = 0;
        scriptFailures.length = 0;
        state.availability = configuration.availability ?? DEFAULT_AVAILABILITY;
        state.supportedLocales = configuration.supportedLocales ?? ['en'];
        state.tokenCount = configuration.tokenCount === undefined ? 7 : configuration.tokenCount;
        state.isTokenCountRejected = configuration.isTokenCountRejected ?? false;
        state.script = configuration.script ?? DEFAULT_SCRIPT;
        state.emitOnStart = configuration.emitOnStart ?? (() => null);
    };

    const setAvailability = (availability: AppleAvailabilityType) => {
        state.availability = availability;
    };

    return {
        module,
        configure,
        setAvailability,
        calls: { starts, resolvedToolCalls, cancelledRequestIds, scriptFailures },
        listenerCount: () => listeners.size
    };
};

export const fakeApple = createFakeAppleFoundationModelsModule();
