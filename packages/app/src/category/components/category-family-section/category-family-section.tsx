import { useHousehold } from '../../../household/hook/use-household.hook';
import { CategoryFamilySectionContent } from '../category-family-section-content/category-family-section-content';

import type { CategoryEntityInterface } from '@budgie/contracts';

interface Props {
    readonly search: string;
    readonly onOpen: (category: CategoryEntityInterface) => void;
}

export const CategoryFamilySection = ({ search, onOpen }: Props) => {
    const { isShared } = useHousehold();

    return isShared ? <CategoryFamilySectionContent search={search} onOpen={onOpen} /> : null;
};
