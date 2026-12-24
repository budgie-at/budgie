import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { getShareExtensionKey } from 'expo-share-intent';

import { isDefined } from '@rnw-community/shared';

import { appAtomRegistry } from '../@generic/constant/app-atom-registry.constant';
import { appRuntime } from '../@generic/runtime/app.runtime';
import { RECEIPT_SCAN_ACTION } from '../receipt/constant/receipt-scan-action.constant';
import { receiptScanRequestAtom } from '../receipt/constant/receipt-scan-request-atom.constant';
import { ReceiptSourceEnum } from '../receipt/enum/receipt-source.enum';
import { enableBankingCallbackUrlAtom } from '../sync/constant/enable-banking-callback-url-atom.constant';
import { enableBankingSetupPathAtom } from '../sync/constant/enable-banking-setup-path-atom.constant';
import { EnableBankingConnectionService } from '../sync/service/enable-banking-connection.service';
import { resolveEnableBankingCallbackUrl } from '../sync/utils/resolve-enable-banking-callback-url.util';

import type { NativeIntent } from 'expo-router';

export const redirectSystemPath: NativeIntent['redirectSystemPath'] = ({ path }) => {
    if (path.includes(getShareExtensionKey())) {
        return null;
    }

    if (path.includes(RECEIPT_SCAN_ACTION)) {
        appAtomRegistry.set(receiptScanRequestAtom, ReceiptSourceEnum.CAMERA);

        return null;
    }

    const enableBankingCallbackUrl = resolveEnableBankingCallbackUrl(path);

    if (isDefined(enableBankingCallbackUrl)) {
        appAtomRegistry.set(enableBankingCallbackUrlAtom, enableBankingCallbackUrl);
        appRuntime.runFork(logAndContinue(Effect.flatMap(EnableBankingConnectionService, connection => connection.closeBrowser)));

        return appAtomRegistry.get(enableBankingSetupPathAtom) ?? '/create-account/ENABLE_BANKING';
    }

    return path;
};
