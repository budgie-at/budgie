import { ExternalSourceEnum } from '@budgie/contracts';
import { BINANCE_API_MANAGEMENT_URL, MONOBANK_AUTH_URL } from '@budgie/sync';
import { msg } from '@lingui/core/macro';

import { BankCredentialsStepConfigInterface } from '../interface/bank-credentials-step-config.interface';

export const BANK_CREDENTIALS_STEP_CONFIG: Partial<Record<ExternalSourceEnum, BankCredentialsStepConfigInterface>> = {
    [ExternalSourceEnum.MONOBANK]: {
        url: MONOBANK_AUTH_URL,
        modalTitle: msg`Create and copy the personal token`,
        warningTitle: msg`Kept inside Budgie’s file on this phone. Sent only to Monobank, never to us.`,
        stepsTitle: msg`How to get a token`,
        openStep: msg`Get token from Monobank`,
        openStepDetail: msg`api.monobank.ua · confirm in the Monobank app`,
        steps: [msg`Copy the token and paste it below`]
    },
    [ExternalSourceEnum.BINANCE]: {
        url: BINANCE_API_MANAGEMENT_URL,
        modalTitle: msg`Create a read-only API key and secret`,
        warningTitle: msg`Not synced: Auto-Invest, Binance Pay, Binance Card, gift cards, sub-account transfers, margin and futures.`,
        stepsTitle: msg`How to configure`,
        openStep: msg`Get API key from Binance`,
        openStepDetail: msg`binance.com · sign in to your account`,
        steps: [
            msg`Create a new System-generated API key`,
            msg`Keep only “Enable Reading” on — never allow trading or withdrawals`,
            msg`Copy the API Key and Secret Key into the fields below`
        ]
    }
};
