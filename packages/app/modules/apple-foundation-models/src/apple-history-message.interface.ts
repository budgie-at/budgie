import type { AppleHistoryRoleEnum } from './apple-history-role.enum';

export interface AppleHistoryMessageInterface {
    readonly role: AppleHistoryRoleEnum;
    readonly content: string;
}
