import { SuggestionStatus } from '@budgie/ai';
import { TagEntityInterface, UserIconNameEnum } from '@budgie/contracts';

import { IconTitleSuggestionRow } from '../icon-title-suggestion-row/icon-title-suggestion-row';
import { IconTitleSuggestionRowSelector } from '../icon-title-suggestion-row/icon-title-suggestion-row.selector';

interface Props {
    readonly tags: readonly Pick<TagEntityInterface, 'id' | 'title'>[];
    readonly status: SuggestionStatus;
    readonly onSelect: (tagId: number) => void;
    readonly testIDPrefix?: string;
}

export const TagChipRow = ({ tags, status, onSelect, testIDPrefix = IconTitleSuggestionRowSelector.Tag }: Props) => (
    <IconTitleSuggestionRow
        items={tags.map(tag => ({
            key: tag.id,
            icon: UserIconNameEnum.Hash,
            title: tag.title,
            onSelect: () => void onSelect(tag.id)
        }))}
        status={status}
        enabled
        testIDPrefix={testIDPrefix}
    />
);
