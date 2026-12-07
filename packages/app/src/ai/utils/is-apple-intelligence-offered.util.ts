import { ChatModelUnavailableReasonEnum } from '@budgie/finance-chat';

import type { AppleIntelligenceAvailabilityInterface } from '../interface/apple-intelligence-availability.interface';

export const isAppleIntelligenceOffered = (appleAvailability: Pick<AppleIntelligenceAvailabilityInterface, 'reason'>): boolean =>
    appleAvailability.reason !== ChatModelUnavailableReasonEnum.PLATFORM;
