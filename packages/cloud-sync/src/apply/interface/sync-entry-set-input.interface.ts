export interface SyncEntrySetInputInterface {
    readonly isUnsent: boolean;
    readonly isContentEqual: boolean;
    readonly isUploaded: boolean;
    readonly isCategoryOnlyLocal: boolean;
    readonly isSameIds: boolean;
    readonly hasBase: boolean;
    readonly isOnlyRecategorisedHere: boolean;
}
