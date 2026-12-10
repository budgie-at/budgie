import { Trans, useLingui } from '@lingui/react/macro';
import { use, useDeferredValue, useState } from 'react';
import { Text, View } from 'react-native';

import { isEmptyArray } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { SearchInput } from '../../../@generic/component/search-input/search-input';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { ThemeAdvancedRowKindEnum } from '../../enum/theme-advanced-row-kind.enum';
import { searchAdvancedRows } from '../../utils/search-advanced-rows.util';
import { ThemeEditorAdvancedColorRow } from '../theme-editor-advanced-color-row/theme-editor-advanced-color-row';
import { ThemeEditorAdvancedScaleRow } from '../theme-editor-advanced-scale-row/theme-editor-advanced-scale-row';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

const ADVANCED_ROW_LIMIT = 40;

export const ThemeEditorAdvancedSection = () => {
    const { t } = useLingui();
    const { palette } = use(ThemeEditorContext);
    const [query, setQuery] = useState('');
    const deferredQuery = useDeferredValue(query);
    const overriddenNames = new Set([...Object.keys(palette.overrides), ...Object.keys(palette.scales.overrides)]);
    const { rows, total } = searchAdvancedRows(deferredQuery, overriddenNames, ADVANCED_ROW_LIMIT);
    const shownCount = rows.length;
    const footer = total > shownCount ? t`Showing ${shownCount} of ${total}. Search to narrow the list.` : null;
    const emptyState = isEmptyArray(rows) ? (
        <Text className="px-3xl pb-lg text-sm text-secondary-foreground">
            <Trans>No matching colors or sizes</Trans>
        </Text>
    ) : null;

    return (
        <GroupedListSection title={t`Advanced`} footer={footer}>
            <View className="p-lg">
                <SearchInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t`Search colors and sizes`}
                    testID={ThemeEditorSelector.AdvancedSearch}
                />
            </View>
            {emptyState}
            {rows.map(row =>
                row.kind === ThemeAdvancedRowKindEnum.COLOR ? (
                    <ThemeEditorAdvancedColorRow key={`${row.kind}:${row.name}`} name={row.name} />
                ) : (
                    <ThemeEditorAdvancedScaleRow key={`${row.kind}:${row.name}`} name={row.name} />
                )
            )}
        </GroupedListSection>
    );
};
