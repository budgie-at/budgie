import { isDefined } from '@rnw-community/shared';

import type { CategoryEntityInterface } from '@budgie/contracts';

const keys = new WeakMap<readonly unknown[], string>();

export const getSuggestionSourceKey = (
    source: readonly (Pick<CategoryEntityInterface, 'id' | 'title'> & Partial<Pick<CategoryEntityInterface, 'icon'>>)[] | null
): string | null => {
    if (!isDefined(source)) {
        return null;
    }
    const cached = keys.get(source);
    if (isDefined(cached)) {
        return cached;
    }
    const key = JSON.stringify(source.map(({ id, title, icon }) => [id, title, icon]));
    keys.set(source, key);

    return key;
};
