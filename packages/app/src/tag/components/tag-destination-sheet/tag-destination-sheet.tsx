import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { DestinationList } from '../../../@generic/component/destination-list/destination-list';
import { DestinationRow } from '../../../@generic/component/destination-row/destination-row';
import { DestinationSheetFooter } from '../../../@generic/component/destination-sheet-footer/destination-sheet-footer';
import { DestinationSheet } from '../../../@generic/component/destination-sheet/destination-sheet';
import { SelectorCreateButton } from '../../../@generic/component/selector-create-button/selector-create-button';
import { SelectorSearchRow } from '../../../@generic/component/selector-search-row/selector-search-row';
import { useDestinationSelection } from '../../../@generic/hook/use-destination-selection.hook';
import { useFormatEntityUsage } from '../../../@generic/hook/use-format-entity-usage.hook';
import { TagsSelectorModalSelector } from '../../../app/tags-selector-modal.selector';
import { useTagsWithUsageQuery } from '../../query/use-tags-with-usage.query';
import { TagEmptyState } from '../tag-empty-state/tag-empty-state';
import { TagMonogram } from '../tag-monogram/tag-monogram';

import type { DestinationCommitCopyInterface } from '../../../@generic/interface/destination-commit-copy.interface';
import type { DestinationSelectionInterface } from '../../../@generic/interface/destination-selection.interface';
import type { TagEntityInterface } from '@budgie/contracts';

interface Props {
    readonly title: string;
    readonly description: string | undefined;
    readonly excludeTagIds: readonly number[];
    readonly commitLabel: string;
    readonly getCommitCopy: (destinationTitle: string) => DestinationCommitCopyInterface;
    readonly selection: DestinationSelectionInterface;
    readonly onCommit: (tagId: number) => void;
    readonly onCreate: (defaultTitle: string) => void;
}

export const TagDestinationSheet = (props: Props) => {
    const { title, description, excludeTagIds, commitLabel, getCommitCopy, selection, onCommit, onCreate } = props;
    const { t } = useLingui();
    const { search, onSearchChange } = selection;
    const formatUsage = useFormatEntityUsage();
    const { tags, usage, isUsageFailure, retryUsage, isFailure, retry } = useTagsWithUsageQuery(search);

    const destinations = tags?.filter(tag => !excludeTagIds.includes(tag.id));
    const { selected, isPending, handleRowSelect, handleCommit } = useDestinationSelection(destinations, selection, onCommit);
    const sections = isDefined(destinations) ? [{ title: t`Your tags`, data: destinations }] : null;
    const commitCopy = isDefined(selected) ? getCommitCopy(selected.title) : null;
    const listExtraData = { selectedId: selected?.id ?? null, isPending, usage };

    const handleClearSearch = () => void onSearchChange('');

    const handleCreateFromSearch = () => void onCreate(search.trim());

    const renderRow = (tag: TagEntityInterface) => (
        <DestinationRow
            id={tag.id}
            title={tag.title}
            subtitle={formatUsage(usage?.get(tag.id))}
            left={<TagMonogram title={tag.title} />}
            isSelected={selected?.id === tag.id}
            isDisabled={isPending}
            onSelect={handleRowSelect}
            testID={TagsSelectorModalSelector.Card(tag.title)}
        />
    );

    return (
        <DestinationSheet
            title={title}
            description={description}
            searchRow={
                <SelectorSearchRow
                    search={search}
                    onSearchChange={onSearchChange}
                    placeholder={t`Search tags…`}
                    testID={TagsSelectorModalSelector.Input}
                >
                    <SelectorCreateButton
                        label={t`Create tag`}
                        onPress={handleCreateFromSearch}
                        testID={TagsSelectorModalSelector.CreateButton}
                    />
                </SelectorSearchRow>
            }
            footer={
                <DestinationSheetFooter
                    commitCopy={commitCopy}
                    commitLabel={commitLabel}
                    pickLabel={t`Pick a tag to continue`}
                    onCommit={handleCommit}
                    testID={TagsSelectorModalSelector.CommitButton}
                />
            }
        >
            <DestinationList
                sections={sections}
                isFailure={isFailure}
                onRetry={retry}
                isUsageFailure={isUsageFailure}
                onRetryUsage={retryUsage}
                renderRow={renderRow}
                extraData={listExtraData}
                emptyState={<TagEmptyState search={search} onClearSearch={handleClearSearch} onCreate={onCreate} />}
            />
        </DestinationSheet>
    );
};
