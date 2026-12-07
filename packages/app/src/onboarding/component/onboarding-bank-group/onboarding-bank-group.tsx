import { useLingui } from '@lingui/react/macro';

import { BankLogo } from '../../../@generic/component/bank-logo/bank-logo';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { getInstitutionTitle } from '../../../account/utils/get-institution-title.util';
import { OnboardingBalancesSelector } from '../onboarding-balances/onboarding-balances.selector';
import { OnboardingBankBalanceRow } from '../onboarding-bank-balance-row/onboarding-bank-balance-row';

import type { AccountWithInstrumentEntityInterface, ExternalSourceEnum } from '@budgie/contracts';

interface Props {
    readonly source: ExternalSourceEnum;
    readonly caption: string;
    readonly accounts: readonly AccountWithInstrumentEntityInterface[];
}

export const OnboardingBankGroup = ({ source, caption, accounts }: Props) => {
    const { t } = useLingui();

    return (
        <GroupedListSection
            title={getInstitutionTitle(t, source, null, null)}
            titleLeading={<BankLogo bankProvider={source} size={20} />}
            footer={caption}
        >
            {accounts.map(account => (
                <OnboardingBankBalanceRow
                    key={account.id}
                    testID={OnboardingBalancesSelector.BankAccount(account.id)}
                    account={account}
                    instrumentSymbol={account.instrument.symbol}
                />
            ))}
        </GroupedListSection>
    );
};
