import { useLingui } from '@lingui/react/macro';

import { CollapsibleChromePage } from '../../@generic/component/collapsible-chrome-page/collapsible-chrome-page';
import { HeaderBackButton } from '../../@generic/component/header-back-button/header-back-button';
import { WealthOverview } from '../../wealth/component/wealth-overview/wealth-overview';
import { WealthSelector } from '../../wealth/selector/wealth.selector';

export default function WealthRoute() {
    const { t } = useLingui();

    return (
        <CollapsibleChromePage
            title={t`Wealth`}
            leading={<HeaderBackButton />}
            testID={WealthSelector.Page}
            contentClassName="px-3xl pb-8xl"
        >
            <WealthOverview />
        </CollapsibleChromePage>
    );
}
