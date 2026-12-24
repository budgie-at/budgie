import { EntryBaseValuationService } from '@budgie/market';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { RefreshedImportedEntriesStatusEnum } from '../enum/refreshed-imported-entries-status.enum';
import { ImportedEntryMatchInterface } from '../interface/imported-entry-match.interface';
import { isSameLedgerEntry } from '../utils/is-same-ledger-entry.util';
import { transactionMapEntryInputToCreateEntity } from '../utils/transaction-map-entry-input-to-create-entity.util';
import { transactionResolveImportedOperationMetadata } from '../utils/transaction-resolve-imported-operation-metadata.util';

import type { BuildRefreshedImportedEntriesInputInterface } from '../interface/build-refreshed-imported-entries-input.interface';
import type {
    TransactionCreateInputInterface,
    TransactionEntryCreateEntityInterface,
    TransactionEntryCreateInputInterface,
    TransactionEntryEntityInterface
} from '@budgie/contracts';

export class RefreshedImportedEntriesService extends Context.Service<RefreshedImportedEntriesService>()(
    '@budgie/ledger/RefreshedImportedEntriesService',
    {
        make: Effect.gen(function* () {
            const entryBaseValuationService = yield* EntryBaseValuationService;

            const valueEntryGroups = Effect.fnUntraced(function* (
                entryGroups: readonly {
                    readonly operatedAt: Date;
                    readonly entries: readonly TransactionEntryCreateEntityInterface[];
                }[]
            ) {
                const flatEntries = entryGroups.flatMap(group => group.entries.map(entry => ({ entry, operatedAt: group.operatedAt })));

                if (!isNotEmptyArray(flatEntries)) {
                    return entryGroups.map((): TransactionEntryCreateEntityInterface[] => []);
                }

                const valuations = yield* entryBaseValuationService.valueMicroUnitEntries(
                    flatEntries.map(({ entry, operatedAt }) => ({
                        accountId: entry.accountId,
                        amount: entry.amount,
                        operatedAt
                    }))
                );
                let cursor = 0;

                return entryGroups.map(group =>
                    group.entries.map(entry => {
                        const valuedEntry: TransactionEntryCreateEntityInterface = { ...entry, ...valuations[cursor] };
                        cursor += 1;

                        return valuedEntry;
                    })
                );
            });

            const buildRefreshedImportedEntry = (
                existingEntry: TransactionEntryEntityInterface,
                matchingInput: TransactionEntryCreateInputInterface,
                transactionId: number
            ): TransactionEntryCreateEntityInterface => {
                const operationEntry = transactionResolveImportedOperationMetadata(existingEntry, matchingInput);
                const hasOperationMetadata =
                    isSameLedgerEntry(existingEntry, matchingInput) &&
                    isDefined(operationEntry.operationInstrumentId) &&
                    isDefined(operationEntry.operationAmount);

                return {
                    transactionId,
                    accountId: existingEntry.accountId,
                    categoryId: existingEntry.categoryId,
                    categorySource: existingEntry.categorySource,
                    mccCategoryId: existingEntry.mccCategoryId,
                    type: existingEntry.type,
                    kind: existingEntry.kind,
                    amount: existingEntry.amount,
                    externalId: matchingInput.externalId ?? existingEntry.externalId,
                    exchangeRate: matchingInput.exchangeRate ?? existingEntry.exchangeRate,
                    toIban: matchingInput.toIban ?? existingEntry.toIban,
                    operationInstrumentId: hasOperationMetadata ? operationEntry.operationInstrumentId : null,
                    operationAmount: hasOperationMetadata ? operationEntry.operationAmount : null
                };
            };

            const findExternalIdMatchIndex = (
                existingEntry: TransactionEntryEntityInterface,
                inputEntries: TransactionEntryCreateInputInterface[]
            ): number | null => {
                if (!isDefined(existingEntry.externalId)) {
                    return null;
                }

                const externalIdMatchIndex = inputEntries.findIndex(inputEntry => inputEntry.externalId === existingEntry.externalId);

                return externalIdMatchIndex === -1 ? null : externalIdMatchIndex;
            };

            const findFallbackMatchIndexes = (
                existingEntry: TransactionEntryEntityInterface,
                inputEntries: TransactionEntryCreateInputInterface[]
            ): number[] =>
                inputEntries.flatMap((inputEntry, index) =>
                    inputEntry.accountId === existingEntry.accountId && inputEntry.type === existingEntry.type ? [index] : []
                );

            const findImportedEntryMatch = (
                existingEntry: TransactionEntryEntityInterface,
                inputEntries: TransactionEntryCreateInputInterface[]
            ): ImportedEntryMatchInterface => {
                const externalIdMatchIndex = findExternalIdMatchIndex(existingEntry, inputEntries);

                if (isDefined(externalIdMatchIndex)) {
                    return {
                        status: RefreshedImportedEntriesStatusEnum.REFRESHED,
                        matchingInputIndex: externalIdMatchIndex
                    };
                }

                const fallbackMatchIndexes = findFallbackMatchIndexes(existingEntry, inputEntries);

                if (!isNotEmptyArray(fallbackMatchIndexes)) {
                    return {
                        status: RefreshedImportedEntriesStatusEnum.NO_MATCH,
                        matchingInputIndex: null
                    };
                }

                if (fallbackMatchIndexes.length > 1) {
                    return {
                        status: RefreshedImportedEntriesStatusEnum.AMBIGUOUS_MATCH,
                        matchingInputIndex: null
                    };
                }

                return {
                    status: RefreshedImportedEntriesStatusEnum.REFRESHED,
                    matchingInputIndex: fallbackMatchIndexes[0]
                };
            };

            const findMatchedExistingEntries = (
                existingEntries: readonly TransactionEntryEntityInterface[],
                inputEntries: readonly TransactionEntryCreateInputInterface[]
            ): Map<number, TransactionEntryEntityInterface> => {
                const remainingInputEntries = [...inputEntries];
                const remainingInputIndexes = inputEntries.map((_entry, index) => index);
                const matchedExistingEntries = new Map<number, TransactionEntryEntityInterface>();

                for (const existingEntry of existingEntries) {
                    const { matchingInputIndex } = findImportedEntryMatch(existingEntry, remainingInputEntries);

                    if (isDefined(matchingInputIndex)) {
                        matchedExistingEntries.set(remainingInputIndexes[matchingInputIndex], existingEntry);
                        remainingInputEntries.splice(matchingInputIndex, 1);
                        remainingInputIndexes.splice(matchingInputIndex, 1);
                    }
                }

                return matchedExistingEntries;
            };

            const buildUnvaluedEntries = (input: BuildRefreshedImportedEntriesInputInterface) => {
                if (input.existingEntries.length !== input.inputEntries.length) {
                    return { status: RefreshedImportedEntriesStatusEnum.LENGTH_MISMATCH, entries: null };
                }

                const remainingInputEntries = [...input.inputEntries];
                const refreshedEntries: TransactionEntryCreateEntityInterface[] = [];

                for (const existingEntry of input.existingEntries) {
                    const importedEntryMatch = findImportedEntryMatch(existingEntry, remainingInputEntries);

                    if (!isDefined(importedEntryMatch.matchingInputIndex)) {
                        return { status: importedEntryMatch.status, entries: null };
                    }

                    const [matchingInput] = remainingInputEntries.splice(importedEntryMatch.matchingInputIndex, 1);
                    refreshedEntries.push(buildRefreshedImportedEntry(existingEntry, matchingInput, input.transactionId));
                }

                return { status: RefreshedImportedEntriesStatusEnum.REFRESHED, entries: refreshedEntries };
            };

            const rebuildUnvaluedEntries = (
                transactionId: number,
                input: TransactionCreateInputInterface,
                existingEntries: readonly TransactionEntryEntityInterface[]
            ): TransactionEntryCreateEntityInterface[] => {
                const matchedExistingEntries = findMatchedExistingEntries(existingEntries, input.entries);

                return input.entries.map((inputEntry, index) => {
                    const entry = transactionMapEntryInputToCreateEntity(inputEntry, transactionId);
                    const existingEntry = matchedExistingEntries.get(index);
                    const userOwnedFields = isDefined(existingEntry)
                        ? { categoryId: existingEntry.categoryId, categorySource: existingEntry.categorySource }
                        : {};

                    return { ...entry, ...userOwnedFields };
                });
            };

            return {
                build: Effect.fn('RefreshedImportedEntriesService.build')(function* (input: BuildRefreshedImportedEntriesInputInterface) {
                    const result = buildUnvaluedEntries(input);

                    if (!isDefined(result.entries)) {
                        return result;
                    }

                    const [entries] = yield* valueEntryGroups([{ operatedAt: input.input.operatedAt, entries: result.entries }]);

                    return { status: RefreshedImportedEntriesStatusEnum.REFRESHED, entries };
                }),
                rebuild: Effect.fn('RefreshedImportedEntriesService.rebuild')(function* (
                    transactionId: number,
                    input: TransactionCreateInputInterface,
                    existingEntries: readonly TransactionEntryEntityInterface[]
                ) {
                    const unvaluedEntries = rebuildUnvaluedEntries(transactionId, input, existingEntries);
                    const [entries] = yield* valueEntryGroups([{ operatedAt: input.operatedAt, entries: unvaluedEntries }]);

                    return entries;
                }),
                buildBatch: Effect.fn('RefreshedImportedEntriesService.buildBatch')(function* (
                    items: readonly {
                        readonly shouldRebuild: boolean;
                        readonly transactionId: number;
                        readonly input: TransactionCreateInputInterface;
                        readonly existingEntries: readonly TransactionEntryEntityInterface[];
                    }[]
                ) {
                    const preparedGroups = items.flatMap(({ shouldRebuild, transactionId, input, existingEntries }) => {
                        if (shouldRebuild) {
                            return [
                                {
                                    transactionId,
                                    operatedAt: input.operatedAt,
                                    entries: rebuildUnvaluedEntries(transactionId, input, existingEntries)
                                }
                            ];
                        }

                        const result = buildUnvaluedEntries({
                            existingEntries: [...existingEntries],
                            inputEntries: input.entries,
                            transactionId,
                            input
                        });

                        return result.status === RefreshedImportedEntriesStatusEnum.REFRESHED && isDefined(result.entries)
                            ? [{ transactionId, operatedAt: input.operatedAt, entries: result.entries }]
                            : [];
                    });

                    if (!isNotEmptyArray(preparedGroups)) {
                        return [];
                    }

                    const valuedGroups = yield* valueEntryGroups(preparedGroups);

                    return preparedGroups.map((group, index) => ({
                        transactionId: group.transactionId,
                        entries: valuedGroups[index]
                    }));
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(RefreshedImportedEntriesService, RefreshedImportedEntriesService.make).pipe(
        Layer.provide(EntryBaseValuationService.layer)
    );
}
