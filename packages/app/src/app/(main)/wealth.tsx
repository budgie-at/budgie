import { useLingui } from '@lingui/react/macro';

import { CollapsibleChromePage } from '../../@generic/component/collapsible-chrome-page/collapsible-chrome-page';
import { GroupedSurface } from '../../@generic/component/grouped-surface/grouped-surface';
import { HeaderBackButton } from '../../@generic/component/header-back-button/header-back-button';
import { RevealGate } from '../../@generic/component/reveal-gate/reveal-gate';
import { SCREEN_CHROME_CONFIG } from '../../@generic/constant/screen-chrome-config.constant';
import { WealthOverview } from '../../wealth/component/wealth-overview/wealth-overview';
import { WealthSelector } from '../../wealth/selector/wealth.selector';

const WEALTH_CHROME_CONFIG = { ...SCREEN_CHROME_CONFIG, collapsedHeaderHeight: 44 };

export default function WealthRoute() {
    const { t } = useLingui();

    return (
        <GroupedSurface>
            <RevealGate isLoading={false}>
                <CollapsibleChromePage
                    title={t`Wealth`}
                    leading={<HeaderBackButton />}
                    chromeConfig={WEALTH_CHROME_CONFIG}
                    testID={WealthSelector.Page}
                    contentClassName="px-3xl pb-8xl"
                >
                    <WealthOverview />
                </CollapsibleChromePage>
            </RevealGate>
        </GroupedSurface>
    );
}
