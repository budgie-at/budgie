export const sortUniqueNumbers = (values: readonly number[]): readonly number[] => [...new Set(values)].sort((left, right) => left - right);
