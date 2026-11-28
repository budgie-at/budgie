import type { AppleErrorEventInterface } from './apple-error-event.interface';
import type { AppleTextEventInterface } from './apple-text-event.interface';
import type { AppleToolCallEventInterface } from './apple-tool-call-event.interface';

export type AppleEventType = AppleTextEventInterface | AppleToolCallEventInterface | AppleErrorEventInterface;
