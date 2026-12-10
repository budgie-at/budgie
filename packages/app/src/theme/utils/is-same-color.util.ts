import type { RgbaColorInterface } from '@budgie/contracts';

export const isSameColor = (first: RgbaColorInterface, second: RgbaColorInterface): boolean =>
    first.red === second.red && first.green === second.green && first.blue === second.blue && first.alpha === second.alpha;
