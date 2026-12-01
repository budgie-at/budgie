import type { FinanceChatMessage } from '@budgie/finance-chat';
import type { IMessage } from 'react-native-gifted-chat';

export interface FinanceGiftedMessageInterface extends IMessage {
    readonly financeMessage: FinanceChatMessage;
}
