import type { AppleEventTypeEnum } from './apple-event-type.enum';

export interface AppleToolCallEventInterface {
    readonly requestId: string;
    readonly type: AppleEventTypeEnum.TOOL_CALL;
    readonly callId: string;
    readonly name: string;
    readonly argumentsJson: string;
}
