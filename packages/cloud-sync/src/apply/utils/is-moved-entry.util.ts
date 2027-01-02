import { CategorySourceEnum, TransactionEntryTypeEnum } from '@budgie/contracts';

import { isDefined, isEmptyString, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { SYNC_BANK_FIELDS, SYNC_OPERATION_FIELDS } from '../constant/sync-bank-fields.constant';

import { isSameEntryContent } from './is-same-entry-content.util';

import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';

export const isMovedEntry = (
    original: SyncEntrySetInputInterface['local'][number],
    moved: SyncEntrySetInputInterface['local'][number],
    externalId: unknown,
    isOppositeMove: boolean
) => {
    const isPrincipal = original['type'] !== TransactionEntryTypeEnum.FEE;
    const isPrincipalMove = isPrincipal && original['accountId'] !== moved['accountId'];
    const isBlankIdCleared = isOppositeMove && isPrincipal && isEmptyString(original['externalId']) && !isDefined(moved['externalId']);
    const isChosen =
        isPrincipal &&
        moved['categorySource'] === CategorySourceEnum.USER &&
        isNumber(moved['categoryId']) &&
        (isOppositeMove || (original['mccCategoryId'] ?? null) === (moved['mccCategoryId'] ?? null));
    const isCleared =
        isPrincipalMove &&
        isNotEmptyString(externalId) &&
        original['externalId'] === externalId &&
        isDefined(original['operationInstrumentId']) === isDefined(original['operationAmount']) &&
        SYNC_BANK_FIELDS.every(
            field => !isDefined(moved[field]) || (!isOppositeMove && field === 'mccCategoryId' && moved[field] === original[field])
        ) &&
        moved['exchangeRate'] === 1;
    const isOperationCleared =
        !isOppositeMove && isPrincipalMove && SYNC_OPERATION_FIELDS.every(field => isNumber(original[field]) && !isDefined(moved[field]));

    return isSameEntryContent(
        [moved],
        [original],
        property =>
            property !== 'accountId' &&
            !(isBlankIdCleared && property === 'externalId') &&
            !(isChosen && property === 'categorySource') &&
            !(isChosen && isOppositeMove && property === 'categoryId') &&
            !(isCleared && (property === 'exchangeRate' || SYNC_BANK_FIELDS.includes(property))) &&
            !(isOperationCleared && SYNC_OPERATION_FIELDS.includes(property)) &&
            (isOppositeMove || property !== 'toIban' || property in moved)
    );
};
