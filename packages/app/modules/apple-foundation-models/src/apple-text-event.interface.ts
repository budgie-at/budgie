import type { AppleEventTypeEnum } from './apple-event-type.enum';

export interface AppleTextEventInterface {
    readonly requestId: string;
    readonly type: AppleEventTypeEnum.DELTA | AppleEventTypeEnum.REPLACE | AppleEventTypeEnum.DONE;
    readonly text: string;
}
