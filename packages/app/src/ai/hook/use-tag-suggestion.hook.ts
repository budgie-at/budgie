import { UseSuggestionReturnInterface } from '@budgie/ai';
import { EmbeddingSuggestionService } from '@budgie/categorization';
import { TagEntityInterface } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';

import { isNotEmptyArray } from '@rnw-community/shared';

import { useGetMccCategoryByIdQuery } from '../../mcc-category/query/use-get-mcc-category-by-id.query';
import { useSearchTagsQuery } from '../../tag/query/use-search-tags.query';
import { embeddingModelSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { AiSubsystemStatusEnum } from '../enum/ai-subsystem-status.enum';
import { getSuggestionSourceKey } from '../utils/get-suggestion-source-key.util';

import { useSuggestionBase } from './use-suggestion-base.hook';

interface UseTagSuggestionParams {
    readonly transactionTitle: string;
    readonly categoryId: number;
    readonly mccCategoryId: number | null;
    readonly comment: string;
    readonly aiContext: string;
    readonly enabled: boolean;
}

export const useTagSuggestion = (params: UseTagSuggestionParams): UseSuggestionReturnInterface<TagEntityInterface> => {
    const { transactionTitle, categoryId, mccCategoryId, comment, aiContext, enabled } = params;

    const embeddingStatus = useAtomValue(embeddingModelSnapshotAtom, snapshot => snapshot.status);
    const embeddingReady = embeddingStatus === AiSubsystemStatusEnum.READY;
    const { tags: allTags, isLoading: isTagsLoading } = useSearchTagsQuery('');
    const { mccCategory, isLoading: isMccLoading } = useGetMccCategoryByIdQuery(mccCategoryId);

    const hasTagsLoaded = isNotEmptyArray(allTags);

    const mccDescription = mccCategory?.fullDescription ?? null;

    const fetchSuggestions = () => {
        if (!isNotEmptyArray(allTags)) {
            return Effect.succeed([]);
        }

        return Effect.flatMap(EmbeddingSuggestionService, embeddingSuggestionService =>
            embeddingSuggestionService.suggestTags(allTags, categoryId, transactionTitle, mccDescription, comment, aiContext)
        );
    };

    const { status, suggestions } = useSuggestionBase({
        enabled,
        readyChecks: [embeddingReady, !isMccLoading, !isTagsLoading, hasTagsLoaded],
        scopeKeyParts: [transactionTitle, categoryId, mccCategoryId, mccDescription, aiContext, enabled, embeddingReady],
        sourceKey: getSuggestionSourceKey(allTags),
        comment,
        fetchSuggestions
    });

    return { status, suggestions };
};
