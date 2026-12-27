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

    for (const role of new Set(inputs.map(getRole))) {
        const roleInputs = inputs.filter(input => getRole(input) === role);
        const lastFirst = storedRows.filter(row => getRole(row) === role).toReversed();
        const isListed = (row: TStored) => roleInputs.some(input => isSameContent(row, input));
        const surplus = Math.max(lastFirst.length - roleInputs.length, 0);
        const removed = new Set([...lastFirst.filter(row => !isListed(row)), ...lastFirst.filter(isListed)].slice(0, surplus));

        lastFirst
            .filter(row => !removed.has(row))
            .toReversed()
            .forEach((row, index) => matches.set(roleInputs[index], row));
    }

    return {
        keptIds: [...matches.values()].map(({ id }) => id),
        changed: [...matches].filter(([input, row]) => !isSameContent(row, input)).map(([input, { id }]) => ({ id, input })),
        added: inputs.filter(input => !matches.has(input))
    };
};
