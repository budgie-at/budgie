export interface SplitMovementInterface {
    readonly entryId: number;
    readonly day: string;
    readonly createdDay: string;
    readonly updatedDay: string;
    readonly units: number;
    readonly isAdjustment: boolean;
    readonly unitPrice: number | null;
    readonly adjustedPrice: number | null;
    readonly isPriceSettled: boolean;
}
