import { expect, it } from 'bun:test';

import * as Arr from 'effect/Array';

import { groupAdjacent } from '../src/apply/utils/group-adjacent.util';

it.each([
    { name: 'nothing', items: [], maxSize: 2, groups: [] },
    { name: 'one key', items: ['a', 'a', 'a'], maxSize: 5, groups: [['a', 'a', 'a']] },
    { name: 'a key that comes back', items: ['a', 'a', 'b', 'a'], maxSize: 5, groups: [['a', 'a'], ['b'], ['a']] },
    { name: 'more items than fit', items: ['a', 'a', 'a', 'b'], maxSize: 2, groups: [['a', 'a'], ['a'], ['b']] }
])('groups $name in order', ({ items, maxSize, groups }) => {
    expect(groupAdjacent(items, item => item, maxSize)).toEqual(groups);
});

it('reads each key once when every item starts a group', () => {
    const items = Arr.makeBy(20_000, index => index);
    const read: number[] = [];
    const groups = groupAdjacent(
        items,
        item => {
            read.push(item);

            return String(item % 2);
        },
        items.length
    );

    expect(read).toEqual(items);
    expect(groups).toHaveLength(items.length);
    expect(groups.flat()).toEqual(items);
});
