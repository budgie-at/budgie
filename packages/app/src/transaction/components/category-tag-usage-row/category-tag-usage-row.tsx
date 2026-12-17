import { useCategoryTagUsageQuery } from '../../../tag/query/use-category-tag-usage.query';
import { TagChipRow } from '../tag-chip-row/tag-chip-row';

interface Props {
    readonly categoryId: number;
    readonly onSelect: (tagId: number) => void;
}

export const CategoryTagUsageRow = ({ categoryId, onSelect }: Props) => {
    const { tags, isLoading } = useCategoryTagUsageQuery(categoryId, true);
    const status = isLoading ? 'loading' : 'success';

    return <TagChipRow tags={tags} status={status} onSelect={onSelect} />;
};
