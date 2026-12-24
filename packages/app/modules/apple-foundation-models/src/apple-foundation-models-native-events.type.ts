import type { AppleEventType } from './apple-event.type';

export type AppleFoundationModelsNativeEventsType = {
    readonly onEvent: (event: AppleEventType) => void;
};
