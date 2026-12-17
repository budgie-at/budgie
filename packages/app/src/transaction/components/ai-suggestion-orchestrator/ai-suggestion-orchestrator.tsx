import { isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { isAiEnabled } from '../../../@generic/utils/is-ai-enabled.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { SuggestionOrchestratorSharedProps } from '../../interface/suggestion-orchestrator-shared-props.type';
import { CategorySuggestionRow } from '../category-suggestion-row/category-suggestion-row';
import { CategoryTagUsageRow } from '../category-tag-usage-row/category-tag-usage-row';
import { CommentSuggestionRow } from '../comment-suggestion-row/comment-suggestion-row';
import { TagSuggestionRow } from '../tag-suggestion-row/tag-suggestion-row';

const hasEmbeddingContext = (transactionTitle: string, mccCategoryId: number | null, comment: string, aiContext: string): boolean =>
    isNotEmptyString(transactionTitle) || isPositiveNumber(mccCategoryId) || isNotEmptyString(comment) || isNotEmptyString(aiContext);

export const AiSuggestionOrchestrator = (props: SuggestionOrchestratorSharedProps) => {
    const isSuggestionsEnabled = useSetting('isAiSuggestionsEnabled');
    const {
        isSplitActive,
        transactionTitle,
        categoryId,
        isCategoryUserConfirmed,
        mccCategoryId,
        comment,
        aiContext,
        hasTagsSelected,
        onSelectCategory,
        onSelectTag,
        onSelectComment
    } = props;

    const safeCategoryId = categoryId ?? 0;
    const hasContext = hasEmbeddingContext(transactionTitle, mccCategoryId, comment, aiContext);
    const hasCategorySelected = isPositiveNumber(safeCategoryId) && isCategoryUserConfirmed;

    const isStageActive = isAiEnabled() && isSuggestionsEnabled && !isSplitActive && hasContext;

    if (isStageActive && !hasCategorySelected) {
        return (
            <CategorySuggestionRow
                transactionTitle={transactionTitle}
                mccCategoryId={mccCategoryId}
                comment={comment}
                aiContext={aiContext}
                enabled
                onSelect={onSelectCategory}
            />
        );
    }

    if (isStageActive && !hasTagsSelected) {
        return (
            <TagSuggestionRow
                transactionTitle={transactionTitle}
                categoryId={safeCategoryId}
                mccCategoryId={mccCategoryId}
                comment={comment}
                aiContext={aiContext}
                enabled
                onSelect={onSelectTag}
            />
        );
    }

    if (isSuggestionsEnabled && !isSplitActive && hasCategorySelected && !hasTagsSelected) {
        return <CategoryTagUsageRow categoryId={safeCategoryId} onSelect={onSelectTag} />;
    }

    if (isStageActive && !isNotEmptyString(comment)) {
        return (
            <CommentSuggestionRow
                transactionTitle={transactionTitle}
                categoryId={safeCategoryId}
                mccCategoryId={mccCategoryId}
                comment={comment}
                aiContext={aiContext}
                enabled
                onSelect={onSelectComment}
            />
        );
    }

    return null;
};
