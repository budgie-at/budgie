import { ChatModelUnavailableReasonEnum } from '@budgie/ai';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const isFinanceChatAppleOffered = (appleAvailability: Pick<FinanceChatAppleAvailabilityInterface, 'reason'>): boolean =>
    appleAvailability.reason !== ChatModelUnavailableReasonEnum.PLATFORM;
