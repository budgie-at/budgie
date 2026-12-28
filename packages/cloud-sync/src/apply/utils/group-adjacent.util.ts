import { isDefined } from '@rnw-community/shared';

export const groupAdjacent = <T>(items: readonly T[], keyOf: (item: T) => string, maxSize: number): ReadonlyArray<readonly [T, ...T[]]> => {
    const groups: [T, ...T[]][] = [];
    let lastKey: string | null = null;

    for (const item of items) {
        const key = keyOf(item);
        const current = groups.at(-1);

        if (isDefined(current) && key === lastKey && current.length < maxSize) {
            current.push(item);
        } else {
            groups.push([item]);
        }

        lastKey = key;
    }

    return groups;
};
