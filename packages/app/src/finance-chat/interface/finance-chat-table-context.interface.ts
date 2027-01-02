import type { MessageDescriptor } from '@lingui/core';

export interface FinanceChatTableContextInterface {
    readonly translate: (descriptor: MessageDescriptor) => string;
    readonly formatAmount: (microUnits: number, symbol: string) => string;
    readonly formatMonth: (month: string) => string;
    readonly formatDate: (date: Date) => string;
}
