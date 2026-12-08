import type { AppleErrorCodeEnum } from './apple-error-code.enum';
import type { AppleEventTypeEnum } from './apple-event-type.enum';

export interface AppleErrorEventInterface {
    readonly requestId: string;
    readonly type: AppleEventTypeEnum.ERROR;
    readonly code: AppleErrorCodeEnum;
    readonly detail: string;
}
