export interface HouseholdShareLabelsInterface {
    readonly isAvailable: boolean;
    readonly isMember: boolean;
    readonly organizerName: string | null;
    readonly hasJoinedMember: boolean;
    readonly includesLaterAccounts: boolean;
}
