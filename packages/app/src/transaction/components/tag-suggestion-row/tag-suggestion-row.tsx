import { isNotEmptyArray } from '@rnw-community/shared';

import { useTagSuggestion } from '../../../ai/hook/use-tag-suggestion.hook';
import { CategoryScopedSuggestionRowPropsInterface } from '../../interface/category-scoped-suggestion-row-props.interface';
import { CategoryTagUsageRow } from '../category-tag-usage-row/category-tag-usage-row';
import { TagChipRow } from '../tag-chip-row/tag-chip-row';

interface Props extends Omit<CategoryScopedSuggestionRowPropsInterface, 'enabled'> {
    readonly isAiStageActive: boolean;
    readonly onSelect: (tagId: number) => void;
}

export const TagSuggestionRow = (props: Props) => {
    const { transactionTitle, categoryId, mccCategoryId, comment, aiContext, isAiStageActive, onSelect } = props;

    const { suggestions, status } = useTagSuggestion({
        transactionTitle,
        categoryId,
        mccCategoryId,
        comment,
        aiContext,
        enabled: isAiStageActive
    });

    const isAiPending = status === 'initializing' || status === 'loading';
    const isAiShown = isAiStageActive && (isAiPending || isNotEmptyArray(suggestions));

    if (!isAiShown) {
        return <CategoryTagUsageRow categoryId={categoryId} onSelect={onSelect} />;
    }

    return <TagChipRow tags={suggestions} status={status} onSelect={onSelect} />;
};
