import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { FIXED_TITLE_CHROME_CONFIG } from '../../../@generic/constant/fixed-title-chrome-config.constant';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';

import type { PropsWithChildren } from 'react';

export const TransactionInfoPage = ({ children }: PropsWithChildren) => (
    <GroupedSurface>
        <ScreenChromeThemeProvider syncNativeScrollOffset config={FIXED_TITLE_CHROME_CONFIG}>
            {children}
        </ScreenChromeThemeProvider>
    </GroupedSurface>
);
