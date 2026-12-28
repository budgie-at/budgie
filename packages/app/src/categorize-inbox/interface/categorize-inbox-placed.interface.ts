import type { CategorizeInboxClusterInterface, CategorizeInboxViewInterface } from '@budgie/categorization';

export interface CategorizeInboxPlacedInterface {
    readonly clusters: CategorizeInboxClusterInterface[];
    readonly hidden: ReadonlySet<number>;
    readonly defaultInstrumentId: number;
    readonly view: CategorizeInboxViewInterface;
}
