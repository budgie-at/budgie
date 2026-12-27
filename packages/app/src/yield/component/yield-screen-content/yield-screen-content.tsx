import { CollapsibleChromeHeader } from '../../../@generic/component/collapsible-chrome-header/collapsible-chrome-header';
import { HeaderBackButton } from '../../../@generic/component/header-back-button/header-back-button';
import { ScreenHeaderBackdrop } from '../../../@generic/component/screen-header-backdrop/screen-header-backdrop';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldSelectionContext } from '../../context/yield-selection.context';
import { YieldCollapsedTitle } from '../yield-collapsed-title/yield-collapsed-title';
import { YieldEmptyState } from '../yield-empty-state/yield-empty-state';
import { YieldOpenPositionButton } from '../yield-open-position-button/yield-open-position-button';
import { YieldScreenList } from '../yield-screen-list/yield-screen-list';
import { YieldScreenTitle } from '../yield-screen-title/yield-screen-title';

import type { YieldScreenStateInterface } from '../../interface/yield-screen-state.interface';

interface Props {
    readonly state: YieldScreenStateInterface;
    readonly hasYield: boolean;
}

export const YieldScreenContent = ({ state, hasYield }: Props) => (
    <YieldScreenContext value={state.screen}>
        <YieldSelectionContext value={state.selection}>
            {hasYield ? <YieldScreenList /> : <YieldEmptyState />}

            <ScreenHeaderBackdrop />

            <CollapsibleChromeHeader
                leading={<HeaderBackButton />}
                trailing={<YieldOpenPositionButton />}
                expandedTitle={<YieldScreenTitle />}
                expandedTitlePointerEvents="box-none"
                collapsedTitle={<YieldCollapsedTitle />}
            />
        </YieldSelectionContext>
    </YieldScreenContext>
);
