import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { GroupedListCheckRow } from '../../../@generic/component/grouped-list-check-row/grouped-list-check-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_SELECTOR_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetCommit } from '../../../@generic/hook/use-morphing-sheet-commit.hook';
import { ImportColumnMapperModalSelector } from '../../../app/import-column-mapper.selector';

import type { ModalResult } from '../../../@generic/type/modal-result.type';

const sortHeaders = (first: string, second: string): number => first.localeCompare(second);

interface Props {
    readonly samples: Record<string, readonly string[]>;
    readonly headers: string[];
    readonly selectedHeaders: string[];
    readonly currentValue: string | undefined;
    readonly fieldLabel: string;
    readonly isRequired: boolean;
    readonly onCommit: (result: ModalResult<'/import-column-mapper'> | null) => void;
}

export const ImportColumnMapperModalContent = (props: Props) => {
    const { samples, headers, selectedHeaders, currentValue, fieldLabel, isRequired, onCommit } = props;
    const { t } = useLingui();
    const commit = useMorphingSheetCommit(onCommit);
    const availableHeaders = headers.filter(header => header === currentValue || !selectedHeaders.includes(header)).sort(sortHeaders);
    const availableCount = availableHeaders.length;
    const canClear = !isRequired || isNotEmptyString(currentValue);
    const description = t({
        message: plural(availableCount, {
            one: '# column available',
            other: '# columns available'
        })
    });

    const handleSelect = (header: string) => () => {
        void commit({ type: 'select', header });
    };

    const handleClear = () => void commit({ type: 'clear' });

    return (
        <ScrollableSheetCard
            header={
                <>
                    <SheetTitleRow title={fieldLabel} />
                    <Text className="text-center text-sm text-secondary-foreground">{description}</Text>
                </>
            }
            ratio={MORPHING_SHEET_SELECTOR_HEIGHT_RATIO}
            contentClassName="px-3xl"
        >
            <GroupedListSection>
                {canClear ? (
                    <GroupedListCheckRow
                        title={t`None`}
                        onPress={handleClear}
                        testID={ImportColumnMapperModalSelector.ClearSelected}
                        isSelected={!isNotEmptyString(currentValue)}
                    />
                ) : null}
                {availableHeaders.map(header => (
                    <GroupedListCheckRow
                        key={header}
                        title={header}
                        titleNumberOfLines={2}
                        subtitle={samples[header]?.[0]}
                        isSelected={header === currentValue}
                        onPress={handleSelect(header)}
                        testID={ImportColumnMapperModalSelector.Header(header)}
                    />
                ))}
            </GroupedListSection>
            {isNotEmptyArray(availableHeaders) ? null : (
                <View className="items-center py-5xl">
                    <Text className="text-secondary-foreground text-[13px]">{t`All columns are already matched`}</Text>
                </View>
            )}
        </ScrollableSheetCard>
    );
};
