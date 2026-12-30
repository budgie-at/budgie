export interface CloudSyncSwitchRecordInterface {
    readonly zone: string;
    readonly claimedAt: number;
    readonly isDone: boolean;
    readonly lineageId: string;
    readonly tag: string | null;
}
