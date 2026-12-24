import { AiModelUnavailableReasonEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { AppleIntelligenceAvailabilityInterface } from '../interface/apple-intelligence-availability.interface';

const PERMANENT_REASONS: ReadonlySet<AiModelUnavailableReasonEnum> = new Set([
    AiModelUnavailableReasonEnum.PLATFORM,
    AiModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE,
    AiModelUnavailableReasonEnum.OS_TOO_OLD
]);

export const isAppleIntelligenceOffered = (appleAvailability: Pick<AppleIntelligenceAvailabilityInterface, 'reason'>): boolean =>
    !isDefined(appleAvailability.reason) || !PERMANENT_REASONS.has(appleAvailability.reason);
