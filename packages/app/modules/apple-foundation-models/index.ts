import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { AppleAvailabilityType } from './src/apple-availability.type';
import type { AppleFoundationModelsClientInterface } from './src/apple-foundation-models-client.interface';
import type { AppleFoundationModelsNativeEventsType } from './src/apple-foundation-models-native-events.type';
import type { AppleStartRequestInterface } from './src/apple-start-request.interface';

declare class AppleFoundationModelsNativeModule extends NativeModule<AppleFoundationModelsNativeEventsType> {
    readonly isCompiledWithFoundationModels: boolean;
    availability(): AppleAvailabilityType;
    supportsLocale(bcp47: string): boolean;
    tokenCount(text: string): Promise<number | null>;
    start(request: AppleStartRequestInterface): Promise<void>;
    resolveToolCall(callId: string, resultText: string): Promise<void>;
    cancel(requestId: string): Promise<void>;
}

export const AppleFoundationModelsModule: AppleFoundationModelsClientInterface | null =
    requireOptionalNativeModule<AppleFoundationModelsNativeModule>('AppleFoundationModels');
