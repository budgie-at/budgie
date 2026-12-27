import { isDefined } from '@rnw-community/shared';

const isSameContent = (stored: object, input: object): boolean => {
    const storedCells = new Map<string, unknown>(Object.entries(stored));

    return Object.entries(input).every(([property, cell]) => (storedCells.get(property) ?? null) === (cell ?? null));
};

export const matchSavedRows = <TInput extends object, TStored extends TInput & { readonly id: number }>(
    storedRows: readonly TStored[],
    inputs: readonly TInput[],
    getRole: (row: TInput) => string
) => {
    const matches = new Map<TInput, TStored>();

    const used = new Set<TStored>();
    const pair = (input: TInput, row: TStored | undefined) => {
        if (isDefined(row)) {
            matches.set(input, row);
            used.add(row);
        }
    };

    inputs.forEach(input =>
        pair(
            input,
            storedRows.find(row => !used.has(row) && getRole(row) === getRole(input) && isSameContent(row, input))
        )
    );
    inputs
        .filter(input => !matches.has(input))
        .forEach(input =>
            pair(
                input,
                storedRows.find(row => !used.has(row) && getRole(row) === getRole(input))
            )
        );

    return {
        keptIds: [...matches.values()].map(({ id }) => id),
        changed: [...matches].filter(([input, row]) => !isSameContent(row, input)).map(([input, { id }]) => ({ id, input })),
        added: inputs.filter(input => !matches.has(input))
    };
};
