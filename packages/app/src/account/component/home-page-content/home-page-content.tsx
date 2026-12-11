import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { FLOATING_TAB_BAR_MIN_BOTTOM_INSET } from '../../../@generic/constant/floating-tab-bar.constant';
import { SCREEN_CHROME_CONFIG } from '../../../@generic/constant/screen-chrome-config.constant';
import { ScreenChromeStickyHeadersProvider } from '../../../@generic/provider/screen-chrome-sticky-headers.provider';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { AiDownloadHomeStatus } from '../../../ai/component/ai-download-home-status/ai-download-home-status';
import { BudgetWidget } from '../../../budget/components/budget-widget/budget-widget';
import { useHomeHoldingReturnsQuery } from '../../query/use-home-holding-returns.query';
import { useHomePageDataQuery } from '../../query/use-home-page-data.query';
import { HomeSectionsList } from '../home-sections-list/home-sections-list';
import { NetWorthCollapsibleHeader } from '../net-worth-collapsible-header/net-worth-collapsible-header';
import { NetWorthComposition } from '../net-worth-composition/net-worth-composition';

const HOME_SCREEN_CHROME_CONFIG = {
    ...SCREEN_CHROME_CONFIG,
    headerHeight: 156,
    collapsedHeaderHeight: 44,
    collapseEnd: 112,
    smallTitleStart: 56,
    largeTitleEnd: 67.2
};

export const HomePageContent = () => {
    const { activeAccountCount, balanceSummary, isLoading, sections } = useHomePageDataQuery();
    const holdingReturns = useHomeHoldingReturnsQuery(sections);
    const { bottom } = useSafeAreaInsets();
    const tabBarBottomInset = Math.max(bottom, FLOATING_TAB_BAR_MIN_BOTTOM_INSET);

    const listHeaderComponent = (
        <View className="mb-lg gap-y-xl pt-xs">
            <View className="px-3xl">
                <NetWorthComposition sections={sections} />
            </View>
            <AiDownloadHomeStatus />
            <BudgetWidget />
        </View>
    );

    return (
        <ScreenChromeThemeProvider config={HOME_SCREEN_CHROME_CONFIG}>
            <GroupedSurface>
                <ScreenChromeStickyHeadersProvider>
                    <NetWorthCollapsibleHeader
                        netWorth={balanceSummary.netWorth}
                        liquidBalanceMicroUnits={balanceSummary.liquidBalanceMicroUnits}
                        cryptoLiquidBalanceMicroUnits={balanceSummary.cryptoLiquidBalanceMicroUnits}
                        isLoading={isLoading}
                    />

                    <HomeSectionsList
                        sections={sections}
                        activeAccountCount={activeAccountCount}
                        isLoading={isLoading}
                        bottomInset={tabBarBottomInset}
                        balancesByAccountId={balanceSummary.balancesByAccountId}
                        holdingReturns={holdingReturns}
                        listHeaderComponent={listHeaderComponent}
                    />
                </ScreenChromeStickyHeadersProvider>
            </GroupedSurface>
        </ScreenChromeThemeProvider>
    );
};
