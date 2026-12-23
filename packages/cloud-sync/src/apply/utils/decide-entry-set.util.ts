import { CategorySourceEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { SyncEntrySetDecisionEnum } from '../enum/sync-entry-set-decision.enum';

import { isSameEntryContent } from './is-same-entry-content.util';

import type { SyncEntrySetDecisionInterface } from '../interface/sync-entry-set-decision.interface';
import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';
import type { SyncCellType } from '../type/sync-cell.type';

const isCategory = (property: string): boolean => property === 'categoryId' || property === 'categorySource';
const isRest = (property: string): boolean => !isCategory(property);
const isUserCategory = ({ categorySource }: Readonly<Record<string, SyncCellType>>): boolean => categorySource === CategorySourceEnum.USER;
const isChosen = (cells: Readonly<Record<string, SyncCellType>>): boolean => isUserCategory(cells) && isDefined(cells['categoryId']);

export const decideEntrySet = ({
    base,
    local,
    server,
    isPending,
    isUploaded,
    isSameIds
}: SyncEntrySetInputInterface): SyncEntrySetDecisionInterface => {
    const { SERVER, MERGE, LOCAL } = SyncEntrySetDecisionEnum;
    const isUnsent = isPending && !(isDefined(base) && isSameEntryContent(local, base)) && !isSameEntryContent(local, server);

    if (!isUnsent || (!isUploaded && !(local.some(isChosen) && !server.some(isChosen)))) {
        return { decision: SERVER, category: null };
    }

    if (!isDefined(base)) {
        return { decision: LOCAL, category: null };
    }

    const isServerSet = isSameEntryContent(local, base, isRest) && !isSameEntryContent(server, base, isRest);
    const isServerCategory =
        isSameEntryContent(local, base, isCategory) ||
        (!isSameEntryContent(server, base, isCategory) && server.every(isUserCategory) && !local.every(isUserCategory));
    const isSingle = [base, local, server].every(rows => rows.length === 1);

    const [category] = isServerCategory ? server : local;
    const changedSet = isServerSet ? SERVER : LOCAL;

    return {
        decision: isSameIds ? MERGE : changedSet,
        category: isSingle && (isSameIds || isServerSet !== isServerCategory) ? category : null
    };
};
