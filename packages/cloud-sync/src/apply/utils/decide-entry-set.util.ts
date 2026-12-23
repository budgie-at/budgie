import { CategorySourceEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { SyncEntrySetDecisionEnum } from '../enum/sync-entry-set-decision.enum';

import { isSameEntryContent } from './is-same-entry-content.util';

import type { SyncEntrySetDecisionInterface } from '../interface/sync-entry-set-decision.interface';
import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';
import type { SyncCellType } from '../type/sync-cell.type';

const { SERVER, MERGE, LOCAL } = SyncEntrySetDecisionEnum;
const isCategory = (property: string): boolean => property === 'categoryId' || property === 'categorySource';
const isAccount = (property: string): boolean => property === 'accountId';
const isUserCategory = ({ categorySource }: Readonly<Record<string, SyncCellType>>): boolean => categorySource === CategorySourceEnum.USER;
const isChosen = (cells: Readonly<Record<string, SyncCellType>>): boolean => isUserCategory(cells) && isDefined(cells['categoryId']);
const pick = (cells: Readonly<Record<string, SyncCellType>>, properties: readonly string[]) =>
    Object.fromEntries(properties.map(property => [property, cells[property] ?? null]));

const isServerCategory = (
    base: SyncEntrySetInputInterface['local'],
    local: SyncEntrySetInputInterface['local'],
    server: SyncEntrySetInputInterface['local']
): boolean =>
    isSameEntryContent(local, base, isCategory) ||
    (!isSameEntryContent(server, base, isCategory) && server.every(isUserCategory) && !local.every(isUserCategory));

const decideKnownBase = (
    base: SyncEntrySetInputInterface['local'],
    { local, server, isSameIds, isSameCurrency }: SyncEntrySetInputInterface
): SyncEntrySetDecisionInterface => {
    const isSingle = [base, local, server].every(rows => rows.length === 1);
    const isRest = (property: string): boolean => !isCategory(property) && !(isSingle && isSameCurrency && isAccount(property));
    const isServerSet = isSameEntryContent(local, base, isRest) && !isSameEntryContent(server, base, isRest);
    const isMovedHere = !isSameEntryContent(local, base, isAccount);
    const isMovedThere = !isSameEntryContent(server, base, isAccount);
    const isMergeable = isSameIds && (isSameCurrency || !(isMovedHere || isMovedThere));
    const changedSet = isServerSet ? SERVER : LOCAL;
    const decision = isMergeable ? MERGE : changedSet;

    if (!isSingle) {
        return { decision, overlay: {} };
    }

    const isCategoryThere = isServerCategory(base, local, server);

    return {
        decision,
        overlay: {
            ...((isMergeable || isServerSet !== isCategoryThere) &&
                pick((isCategoryThere ? server : local)[0], ['categoryId', 'categorySource'])),
            ...(isSameCurrency &&
                !isMergeable &&
                (isServerSet ? isMovedHere : isMovedThere && !isMovedHere) &&
                pick((isServerSet ? local : server)[0], ['accountId']))
        }
    };
};

export const decideEntrySet = (input: SyncEntrySetInputInterface): SyncEntrySetDecisionInterface => {
    const { base, local, server, isPending, isUploaded } = input;
    const isUnsent = isPending && !(isDefined(base) && isSameEntryContent(local, base)) && !isSameEntryContent(local, server);

    if (!isUnsent || (!isUploaded && !(local.some(isChosen) && !server.some(isChosen)))) {
        return { decision: SERVER, overlay: {} };
    }

    return isDefined(base) ? decideKnownBase(base, input) : { decision: LOCAL, overlay: {} };
};
