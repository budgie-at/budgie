import { UserIconNameEnum } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isNotEmptyArray } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { useTagSuggestion } from '../../../ai/hook/use-tag-suggestion.hook';
import { categoryTagUsageAtom } from '../../../tag/query/use-category-tag-usage.query';
import { CategoryScopedSuggestionRowPropsInterface } from '../../interface/category-scoped-suggestion-row-props.interface';
import { IconTitleSuggestionRow } from '../icon-title-suggestion-row/icon-title-suggestion-row';
import { IconTitleSuggestionRowSelector } from '../icon-title-suggestion-row/icon-title-suggestion-row.selector';

interface Props extends Omit<CategoryScopedSuggestionRowPropsInterface, 'enabled'> {
    readonly isAiStageActive: boolean;
    readonly onSelect: (tagId: number) => void;
}

export const TagSuggestionRow = (props: Props) => {
    const { transactionTitle, categoryId, mccCategoryId, comment, aiContext, isAiStageActive, onSelect } = props;

    const { suggestions: aiSuggestions, status: aiStatus } = useTagSuggestion({
        transactionTitle,
        categoryId,
        mccCategoryId,
        comment,
        aiContext,
        enabled: isAiStageActive
    });
    const usageTags = AsyncResult.getOrElse(useLiveAtomValue(categoryTagUsageAtom(categoryId)), () => []).map(row => row.tag);

    const isAiPending = aiStatus === 'initializing' || aiStatus === 'loading';
    const isAiShown = isAiStageActive && (isAiPending || isNotEmptyArray(aiSuggestions));
    const suggestions = isAiShown ? aiSuggestions : usageTags;
    const status = isAiShown ? aiStatus : 'success';

    return (
        <IconTitleSuggestionRow
            items={suggestions.map(tag => ({
                key: tag.id,
                icon: UserIconNameEnum.Hash,
                title: tag.title,
                onSelect: () => void onSelect(tag.id)
            }))}
            status={status}
            enabled
            testIDPrefix={IconTitleSuggestionRowSelector.Tag}
        />
    );
};
