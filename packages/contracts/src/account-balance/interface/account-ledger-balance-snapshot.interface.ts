export interface AccountLedgerBalanceSnapshotInterface {
    readonly balance: number;
    readonly latestEntryCreatedAtSeconds: number | null;
}
