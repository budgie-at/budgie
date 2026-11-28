import type { AppleAvailabilityType } from './apple-availability.type';
import type { AppleEventType } from './apple-event.type';
import type { AppleStartRequestInterface } from './apple-start-request.interface';
import type { EventSubscription } from 'expo';

export interface AppleFoundationModelsClientInterface {
    readonly isCompiledWithFoundationModels: boolean;
    readonly availability: () => AppleAvailabilityType;
    readonly supportsLocale: (bcp47: string) => boolean;
    readonly tokenCount: (text: string) => Promise<number | null>;
    readonly start: (request: AppleStartRequestInterface) => Promise<void>;
    readonly resolveToolCall: (callId: string, resultText: string) => Promise<void>;
    readonly cancel: (requestId: string) => Promise<void>;
    readonly addListener: (eventName: 'onEvent', listener: (event: AppleEventType) => void) => EventSubscription;
}
