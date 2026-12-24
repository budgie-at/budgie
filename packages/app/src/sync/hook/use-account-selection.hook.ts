import { SyncAccountPreviewInterface } from '@budgie/sync';
import { useState } from 'react';

import { AccountSelectionInterface } from '../interface/account-selection.interface';

export const useAccountSelection = (): AccountSelectionInterface => {
    const [accountPreviews, setAccountPreviews] = useState<SyncAccountPreviewInterface[]>([]);
    const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());

    const setPreviews = (previews: SyncAccountPreviewInterface[], selectedPreviews?: SyncAccountPreviewInterface[]) => {
        const resolvedSelection = selectedPreviews ?? previews.filter(preview => preview.hasSync);

        setAccountPreviews(previews);
        setSelectedAccounts(new Set(resolvedSelection.map(preview => preview.externalId)));
    };

    const onToggle = (externalId: string) => {
        setSelectedAccounts(previous => {
            const next = new Set(previous);
            if (next.has(externalId)) {
                next.delete(externalId);
            } else {
                next.add(externalId);
            }

            return next;
        });
    };

    const onSelectAll = (externalIds: readonly string[]) => {
        setSelectedAccounts(previous => new Set([...previous, ...externalIds]));
    };

    const onDeselectAll = (externalIds: readonly string[]) => {
        setSelectedAccounts(previous => new Set([...previous].filter(externalId => !externalIds.includes(externalId))));
    };

    return { accountPreviews, selectedAccounts, setPreviews, onToggle, onSelectAll, onDeselectAll };
};
