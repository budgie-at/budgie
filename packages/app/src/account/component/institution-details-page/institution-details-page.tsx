import { AccountTypeEnum, ExternalSourceEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { CollapsibleChromeHeader } from '../../../@generic/component/collapsible-chrome-header/collapsible-chrome-header';
import { CollapsibleChromeLegendList } from '../../../@generic/component/collapsible-chrome-legend-list/collapsible-chrome-legend-list';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { HeaderBackButton } from '../../../@generic/component/header-back-button/header-back-button';
import { RevealGate } from '../../../@generic/component/reveal-gate/reveal-gate';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { InstitutionSelector } from '../../../app/(main)/institution/institution.selector';
import { resolveDisplayDecimalPlaces } from '../../../i18n/utils/resolve-display-decimal-places.util';
import { isListedSecurityType } from '../../../instrument/utils/is-listed-security-type.util';
import { decimalPlacesAtom, defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { BankIntegrationContext } from '../../../sync/context/bank-integration.context';
import { getBankIntegrationCapabilities } from '../../../sync/utils/get-bank-integration-capabilities.util';
import { CollapsibleChromeTransactionList } from '../../../transaction/components/collapsible-chrome-transaction-list/collapsible-chrome-transaction-list';
import { TransactionAccountTitlePrefixContext } from '../../../transaction/context/transaction-account-title-prefix.context';
import { ACCOUNT_DETAILS_SCREEN_CHROME_CONFIG } from '../../constant/account-details-screen-chrome-config.constant';
import { useIsStaticAccountDetailsHeader } from '../../hook/use-is-static-account-details-header.hook';
import { getInstitutionTitle } from '../../utils/get-institution-title.util';
import { AccountDetailsHeaderBackdrop } from '../account-details-header-backdrop/account-details-header-backdrop';
import { AccountDetailsHeroBalance } from '../account-details-hero-balance/account-details-hero-balance';
import { AccountDetailsStaticTitle } from '../account-details-static-title/account-details-static-title';
import { AccountDetailsTitle } from '../account-details-title/account-details-title';
import { InstitutionDetailsSummary } from '../institution-details-summary/institution-details-summary';
import { InstitutionSettingsButton } from '../institution-settings-button/institution-settings-button';

import type { HomeAccountBalanceInterface } from '../../interface/home-account-balance.interface';
import type { InstitutionGroupInterface } from '../../interface/institution-group.interface';
import type { BankIntegrationEntityInterface } from '@budgie/contracts';

const NO_ITEMS: readonly never[] = [];
const renderNothing = () => null;

interface Props {
    readonly integration: BankIntegrationEntityInterface;
    readonly institution: InstitutionGroupInterface;
    readonly balancesByAccountId: ReadonlyMap<number, HomeAccountBalanceInterface>;
}

export const InstitutionDetailsPage = ({ integration, institution, balancesByAccountId }: Props) => {
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const decimalPlaces = useAtomValue(decimalPlacesAtom);
    const displayTotal =
        Number(institution.total.toFixed(resolveDisplayDecimalPlaces(institution.total, decimalPlaces))) === 0 ? 0 : institution.total;
    const totalAccount = { type: AccountTypeEnum.BANK, instrument: defaultInstrument };
    const isStaticHeader = useIsStaticAccountDetailsHeader();
    const title = getInstitutionTitle(t, institution.provider, institution.label, institution.groupNumber);
    const contextValue = { integration, capabilities: getBankIntegrationCapabilities(integration) };
    const titlePrefix = institution.provider === ExternalSourceEnum.INZHUR ? null : institution.provider;
    const headerTitle = isStaticHeader ? (
        <AccountDetailsStaticTitle title={title} balance={displayTotal} account={totalAccount} />
    ) : (
        <AccountDetailsTitle title={title} />
    );

    const isEmptyBrokerage =
        institution.provider === ExternalSourceEnum.MANUAL &&
        !institution.accounts.some(
            account => isListedSecurityType(account.instrument.type) || balancesByAccountId.get(account.id)?.hasLedgerHistory === true
        );
    const summary = <InstitutionDetailsSummary institution={institution} balancesByAccountId={balancesByAccountId} />;

    const transactionList = (
        <View className="flex-1">
            {isEmptyBrokerage ? (
                <CollapsibleChromeLegendList data={NO_ITEMS} renderItem={renderNothing} ListHeaderComponent={summary} />
            ) : (
                <TransactionAccountTitlePrefixContext.Provider value={titlePrefix}>
                    <CollapsibleChromeTransactionList accountIds={institution.accounts.map(account => account.id)}>
                        {summary}
                    </CollapsibleChromeTransactionList>
                </TransactionAccountTitlePrefixContext.Provider>
            )}
        </View>
    );

    return (
        <GroupedSurface testID={InstitutionSelector.Page}>
            <RevealGate isLoading={false}>
                <BankIntegrationContext.Provider value={contextValue}>
                    <ScreenChromeThemeProvider config={ACCOUNT_DETAILS_SCREEN_CHROME_CONFIG}>
                        <ScreenChromeFrame>
                            {transactionList}
                            <AccountDetailsHeaderBackdrop />
                            <CollapsibleChromeHeader
                                leading={<HeaderBackButton />}
                                trailing={<InstitutionSettingsButton integrationId={integration.id} />}
                                expandedTitle={null}
                                collapsedTitle={null}
                            />
                            {headerTitle}
                            <AccountDetailsHeroBalance balance={displayTotal} account={totalAccount} />
                        </ScreenChromeFrame>
                    </ScreenChromeThemeProvider>
                </BankIntegrationContext.Provider>
            </RevealGate>
        </GroupedSurface>
    );
};
