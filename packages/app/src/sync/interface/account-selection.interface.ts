import { SyncAccountPreviewInterface } from '@budgie/sync';

export interface AccountSelectionInterface {
    readonly accountPreviews: SyncAccountPreviewInterface[];
    readonly selectedAccounts: Set<string>;
    readonly setPreviews: (previews: SyncAccountPreviewInterface[], selectedPreviews?: SyncAccountPreviewInterface[]) => void;
    readonly onToggle: (externalId: string) => void;
    readonly onSelectAll: (externalIds: readonly string[]) => void;
    readonly onDeselectAll: (externalIds: readonly string[]) => void;
}
