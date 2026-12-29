import { SyncErrorCodeEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

import { BinanceKeyPermissionsError } from '../../binance/error/binance-key-permissions.error';
import { EnableBankingErrorCodeEnum } from '../../enable-banking/enum/enable-banking-error-code.enum';
import { SyncConsentExpiredError } from '../error/sync-consent-expired.error';
import { SyncInvalidResponseError } from '../error/sync-invalid-response.error';
import { SyncNetworkError } from '../error/sync-network.error';
import { SyncRateLimitedError } from '../error/sync-rate-limited.error';
import { SyncRegionUnavailableError } from '../error/sync-region-unavailable.error';
import { SyncUnauthorizedError } from '../error/sync-unauthorized.error';

const ERROR_CODE_BY_API_CODE = new Map<string, SyncErrorCodeEnum>([
    [EnableBankingErrorCodeEnum.ACCOUNT_NOT_LINKED, SyncErrorCodeEnum.ACCOUNT_NOT_LINKED],
    [EnableBankingErrorCodeEnum.ASPSP_ACCOUNT_NOT_ACCESSIBLE, SyncErrorCodeEnum.ACCOUNT_NOT_LINKED],
    [EnableBankingErrorCodeEnum.ASPSP_ERROR, SyncErrorCodeEnum.BANK_UNAVAILABLE],
    [EnableBankingErrorCodeEnum.ASPSP_TIMEOUT, SyncErrorCodeEnum.BANK_UNAVAILABLE],
    ['-1021', SyncErrorCodeEnum.CLOCK_SKEW]
]);

export const resolveSyncErrorCode = (error: unknown): SyncErrorCodeEnum | null => {
    if (Schema.is(SyncUnauthorizedError)(error)) {
        return SyncErrorCodeEnum.UNAUTHORIZED;
    }

    if (Schema.is(SyncConsentExpiredError)(error)) {
        return SyncErrorCodeEnum.CONSENT_EXPIRED;
    }

    if (Schema.is(SyncInvalidResponseError)(error)) {
        return ERROR_CODE_BY_API_CODE.get(String(error.apiCode)) ?? null;
    }

    if (Schema.is(BinanceKeyPermissionsError)(error)) {
        return SyncErrorCodeEnum.KEY_PERMISSIONS;
    }

    if (Schema.is(SyncRateLimitedError)(error)) {
        return SyncErrorCodeEnum.RATE_LIMITED;
    }

    if (Schema.is(SyncRegionUnavailableError)(error)) {
        return SyncErrorCodeEnum.REGION_UNAVAILABLE;
    }

    if (Schema.is(SyncNetworkError)(error)) {
        return SyncErrorCodeEnum.NETWORK;
    }

    return null;
};
