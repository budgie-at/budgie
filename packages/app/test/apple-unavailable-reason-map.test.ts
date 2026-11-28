import { ChatModelUnavailableReasonEnum } from '@budgie/ai';
import { describe, expect, it } from '@effect/vitest';

import { AppleUnavailableReasonEnum } from '../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { APPLE_UNAVAILABLE_REASON_MAP } from '../src/finance-chat/constant/apple-unavailable-reason-map.constant';

describe('APPLE_UNAVAILABLE_REASON_MAP', () => {
    it('keeps identical reasons and treats an unknown module reason as a model that is not ready', () => {
        expect(APPLE_UNAVAILABLE_REASON_MAP[AppleUnavailableReasonEnum.OS_TOO_OLD]).toBe(ChatModelUnavailableReasonEnum.OS_TOO_OLD);
        expect(APPLE_UNAVAILABLE_REASON_MAP[AppleUnavailableReasonEnum.PLATFORM]).toBe(ChatModelUnavailableReasonEnum.PLATFORM);
        expect(APPLE_UNAVAILABLE_REASON_MAP[AppleUnavailableReasonEnum.UNKNOWN]).toBe(ChatModelUnavailableReasonEnum.MODEL_NOT_READY);
    });
});
