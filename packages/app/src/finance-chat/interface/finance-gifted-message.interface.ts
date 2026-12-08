import type { FinanceChatSourceInterface } from '@budgie/finance-chat';
import type { IMessage } from 'react-native-gifted-chat';

export interface FinanceGiftedMessageInterface extends IMessage {
    readonly testID: string;
    readonly sources: readonly FinanceChatSourceInterface[];
    readonly isAmountText: boolean;
    readonly isStreaming: boolean;
    readonly isPartial: boolean;
}
