import { useLingui } from '@lingui/react/macro';
import { useWindowDimensions } from 'react-native';

import { BankLogo } from '../../../@generic/component/bank-logo/bank-logo';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { getInstitutionTitle } from '../../../account/utils/get-institution-title.util';
import { useGetBankIntegrationByIdQuery } from '../../../sync/query/use-get-bank-integration-by-id.query';
import { OnboardingBalancesSelector } from '../onboarding-balances/onboarding-balances.selector';
import { OnboardingBankBalanceRow } from '../onboarding-bank-balance-row/onboarding-bank-balance-row';

import type { AccountWithInstrumentEntityInterface, ExternalSourceEnum } from '@budgie/contracts';

interface Props {
    readonly source: ExternalSourceEnum;
    readonly integrationId: number | null;
    readonly caption: string;
    readonly accounts: readonly AccountWithInstrumentEntityInterface[];
}

export const OnboardingBankGroup = ({ source, integrationId, caption, accounts }: Props) => {
    const { t } = useLingui();
    const { fontScale } = useWindowDimensions();

    const { integration } = useGetBankIntegrationByIdQuery(integrationId ?? 0);

    const label = integration?.label ?? null;
    const title = getInstitutionTitle(t, source, label, null);
    const logoSize = Math.min(28, Math.round(24 * fontScale));

    return (
        <GroupedListSection
            title={title}
            titleLeading={<BankLogo bankProvider={source} bankName={label} size={logoSize} />}
            footer={caption}
        >
            {accounts.map(account => (
                <OnboardingBankBalanceRow
                    key={account.id}
                    testID={OnboardingBalancesSelector.BankAccount(account.id)}
                    account={account}
                    source={source}
                    instrumentSymbol={account.instrument.symbol}
                />
            ))}
        </GroupedListSection>
    );
};
