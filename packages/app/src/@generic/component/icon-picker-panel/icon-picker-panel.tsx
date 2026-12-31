import { UserIconNameEnum, UserIconType, isEmojiIcon } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useDeferredValue, useRef, useState } from 'react';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { IconSelectorModalSelector } from '../../../app/icon-selector-modal.selector';
import { ICON_SELECTOR_COLUMNS } from '../../constant/icon-selector-columns.constant';
import { useSurfaceSettled } from '../../context/surface-settled.context';
import { IconSelectorSectionEnum } from '../../enum/icon-selector-section.enum';
import { useIconSearchCatalog } from '../../hook/use-icon-search-catalog.hook';
import { iconSearchService } from '../../service/icon-search.service';
import { buildIconSelectorRows } from '../../utils/build-icon-selector-rows.util';
import { resolveReiconIcon } from '../../utils/resolve-reicon-icon.util';
import { IconSelectorEmptyState } from '../icon-selector-empty-state/icon-selector-empty-state';
import { IconSelectorList } from '../icon-selector-list/icon-selector-list';
import { SelectorModalSearchHeader } from '../selector-modal-search-header/selector-modal-search-header';
import { SheetSurface } from '../sheet-surface/sheet-surface';
import { SurfaceSettledSlot } from '../surface-settled-slot/surface-settled-slot';

import type { LegendListRef } from '@legendapp/list/react-native';

interface Props {
    readonly selectedIcon?: UserIconType;
    readonly keywords?: string[];
    readonly excludedIcons?: readonly UserIconNameEnum[];
    readonly onSelect: (icon: UserIconType) => void;
}

export const IconPickerPanel = ({ selectedIcon, keywords = [], excludedIcons, onSelect }: Props) => {
    const { t } = useLingui();
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const listRef = useRef<LegendListRef>(null);
    const isSettled = useSurfaceSettled();
    const { entries, isLoading, isFailure, retry } = useIconSearchCatalog();

    const handleSearchChange = (value: string) => {
        setSearch(value);
        void listRef.current?.scrollToOffset({ offset: 0, animated: false });
    };

    const deferredQuery = deferredSearch.trim();
    const isSearching = isNotEmptyString(deferredQuery);
    const selectedCatalogIcon = isDefined(selectedIcon) && !isEmojiIcon(selectedIcon) ? resolveReiconIcon(selectedIcon) : selectedIcon;
    const activeEntries = isSettled ? entries : [];
    const popularEntries = [
        activeEntries.find(entry => entry.icon === selectedCatalogIcon),
        ...iconSearchService.suggest(activeEntries, keywords, excludedIcons).filter(entry => entry.icon !== selectedCatalogIcon)
    ]
        .filter(isDefined)
        .slice(0, ICON_SELECTOR_COLUMNS);
    const matches = isSearching
        ? iconSearchService.rank(activeEntries, [deferredQuery])
        : activeEntries.filter(entry => !popularEntries.includes(entry));
    const rows = isSettled
        ? buildIconSelectorRows([
              { id: IconSelectorSectionEnum.POPULAR, title: t`Popular`, entries: isSearching ? [] : popularEntries },
              { id: IconSelectorSectionEnum.ICONS, title: t`Icons`, entries: matches.filter(({ icon }) => !isEmojiIcon(icon)) },
              { id: IconSelectorSectionEnum.EMOJI, title: t`Emoji`, entries: matches.filter(({ icon }) => isEmojiIcon(icon)) }
          ])
        : [];

    return (
        <SheetSurface
            header={
                <SelectorModalSearchHeader
                    search={search}
                    onSearchChange={handleSearchChange}
                    title={t`Icon`}
                    placeholder={t`Search icons`}
                    testID={IconSelectorModalSelector.SearchInput}
                />
            }
        >
            <SurfaceSettledSlot>
                <IconSelectorList
                    listRef={listRef}
                    rows={rows}
                    selectedIcon={selectedCatalogIcon}
                    onSelect={onSelect}
                    emptyState={
                        <IconSelectorEmptyState query={deferredQuery} isFailure={isFailure} isLoading={isLoading} onRetry={retry} />
                    }
                />
            </SurfaceSettledSlot>
        </SheetSurface>
    );
};
