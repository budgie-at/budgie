import { AccountDebtTypeEnum, AccountTypeEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { CollapsibleChromeHeader } from '../../../@generic/component/collapsible-chrome-header/collapsible-chrome-header';
import { CollapsibleChromeScrollFade } from '../../../@generic/component/collapsible-chrome-scroll-fade/collapsible-chrome-scroll-fade';
import { HeaderBackButton } from '../../../@generic/component/header-back-button/header-back-button';
import { ScreenHeaderBackdrop } from '../../../@generic/component/screen-header-backdrop/screen-header-backdrop';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { isViewOnlyRow } from '../../../@generic/utils/is-view-only-row.util';
import { InstallmentPlanScheduleSummary } from '../../../installment-plan/component/installment-plan-schedule-summary/installment-plan-schedule-summary';
import { CollapsibleChromeTransactionList } from '../../../transaction/components/collapsible-chrome-transaction-list/collapsible-chrome-transaction-list';
import { ACCOUNT_DETAILS_SCREEN_CHROME_CONFIG } from '../../constant/account-details-screen-chrome-config.constant';
import { useIsStaticAccountDetailsHeader } from '../../hook/use-is-static-account-details-header.hook';
import { useDebtAccountProgressSummaryQuery } from '../../query/use-debt-account-progress-summary.query';
import { getAccountDisplayTitle } from '../../utils/get-account-display-title.util';
import { isUntrackedOwnAccount } from '../../utils/is-untracked-own-account.util';
import { AccountActionsMenu } from '../account-actions-menu/account-actions-menu';
import { AccountDetailsHero } from '../account-details-hero/account-details-hero';
import { AccountDetailsMenuControls } from '../account-details-menu-controls/account-details-menu-controls';
import { AccountDetailsNavBalance } from '../account-details-nav-balance/account-details-nav-balance';
import { AccountDetailsStaticTitle } from '../account-details-static-title/account-details-static-title';
import { AccountDetailsTitle } from '../account-details-title/account-details-title';
import { AccountDetailsYieldEntry } from '../account-details-yield-entry/account-details-yield-entry';
import { AccountValueHeroBalance } from '../account-value-hero-balance/account-value-hero-balance';
import { DebtAccountBalance } from '../debt-account-balance/debt-account-balance';
import { DepositDetailsCard } from '../deposit-details-card/deposit-details-card';

import type { AccountWithInstrumentEntityInterface } from '@budgie/contracts';

interface Props {
    readonly account: AccountWithInstrumentEntityInterface;
    readonly balance: number;
}

export const AccountDetailsContent = ({ account, balance }: Props) => {
    const isDebt = account.type === AccountTypeEnum.DEBT;
    const debtProgressSummary = useDebtAccountProgressSummaryQuery(account.id, isDebt);
    const isStaticHeader = useIsStaticAccountDetailsHeader();
    const instrumentSymbol = account.instrument.symbol;
    const isViewOnly = isViewOnlyRow(account);
    const headerTrailing = isUntrackedOwnAccount(account) || isViewOnly ? null : <AccountActionsMenu account={account} />;

    const accountSummary = isDebt ? (
        <CollapsibleChromeScrollFade>
            <View className="gap-y-md">
                {isViewOnly ? (
                    <Text className="text-sm text-secondary-foreground text-center">
                        <Trans>Shared by a family member</Trans>
                    </Text>
                ) : null}
                <DebtAccountBalance
                    accountId={account.id}
                    debtType={account.debtType}
                    instrumentSymbol={instrumentSymbol}
                    summary={debtProgressSummary}
                />

                {account.debtType === AccountDebtTypeEnum.INSTALLMENT ? (
                    <InstallmentPlanScheduleSummary accountId={account.id} instrumentSymbol={instrumentSymbol} />
                ) : null}
            </View>
        </CollapsibleChromeScrollFade>
    ) : (
        <View className="gap-y-4xl">
            <AccountDetailsHero account={account} balance={balance} />

            {account.type === AccountTypeEnum.DEPOSIT ? (
                <CollapsibleChromeScrollFade>
                    <DepositDetailsCard
                        balance={balance}
                        instrumentSymbol={instrumentSymbol}
                        interestRate={account.interestRate}
                        deadline={account.deadline}
                    />
                </CollapsibleChromeScrollFade>
            ) : null}

            <AccountDetailsYieldEntry accountId={account.id} />
        </View>
    );

    const animatedTitle = (
        <>
            <AccountDetailsTitle title={getAccountDisplayTitle(account)} />

            {isDebt ? <AccountDetailsNavBalance balance={balance} instrumentSymbol={instrumentSymbol} /> : null}
        </>
    );
    const accountIds = [account.id];
    const headerTitle = isStaticHeader ? (
        <AccountDetailsStaticTitle title={getAccountDisplayTitle(account)} balance={balance} account={account} />
    ) : (
        animatedTitle
    );

    return (
        <AccountDetailsMenuControls account={account}>
            <ScreenChromeThemeProvider config={ACCOUNT_DETAILS_SCREEN_CHROME_CONFIG}>
                <ScreenChromeFrame>
                    <CollapsibleChromeTransactionList accountIds={accountIds}>{accountSummary}</CollapsibleChromeTransactionList>

                    <ScreenHeaderBackdrop />

                    <CollapsibleChromeHeader
                        leading={<HeaderBackButton />}
                        trailing={headerTrailing}
                        expandedTitle={null}
                        collapsedTitle={null}
                    />

                    {headerTitle}

                    {isDebt ? null : <AccountValueHeroBalance balance={balance} account={account} />}
                </ScreenChromeFrame>
            </ScreenChromeThemeProvider>
        </AccountDetailsMenuControls>
    );
};
