import { isDefined } from '@rnw-community/shared';

const isSameContent = (stored: object, input: object): boolean => {
    const storedCells = new Map<string, unknown>(Object.entries(stored));

    return Object.entries(input).every(([property, cell]) => (storedCells.get(property) ?? null) === (cell ?? null));
};

export const matchSavedRows = <TInput extends object>(
    storedRows: readonly (TInput & { readonly id: number })[],
    inputs: readonly TInput[],
    getRole: (row: TInput) => string
) => {
    const free = new Set(storedRows);
    const take = (input: TInput, isMatch: (row: TInput & { readonly id: number }) => boolean) => {
        const match = [...free].find(row => getRole(row) === getRole(input) && isMatch(row)) ?? null;

        if (isDefined(match)) {
            free.delete(match);
        }

        return { input, match };
    };

    const exact = inputs.map(input => take(input, row => isSameContent(row, input)));
    const rest = exact.filter(({ match }) => !isDefined(match)).map(({ input }) => take(input, () => true));

    return {
        keptIds: [...exact, ...rest].flatMap(({ match }) => (isDefined(match) ? [match.id] : [])),
        changed: rest.flatMap(({ input, match }) => (isDefined(match) ? [{ id: match.id, input }] : [])),
        added: rest.filter(({ match }) => !isDefined(match)).map(({ input }) => input)
    };
};
