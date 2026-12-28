export interface ProgressSnapshotInterface {
    readonly isRebuilding?: boolean;
    readonly percent: number;
    readonly pending: number;
    readonly total: number;
}
