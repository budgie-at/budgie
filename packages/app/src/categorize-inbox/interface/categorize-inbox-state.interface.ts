import { CategorizeInboxPlacedInterface } from './categorize-inbox-placed.interface';

import type { CategorizeInboxRowInterface, CategorizeInboxSessionInterface } from '@budgie/categorization';

export interface CategorizeInboxStateInterface {
    readonly session: CategorizeInboxSessionInterface;
    readonly placed: CategorizeInboxPlacedInterface | null;
    readonly rows: CategorizeInboxRowInterface[];
    readonly hidden: Set<number>;
    readonly excluded: Set<number>;
}
