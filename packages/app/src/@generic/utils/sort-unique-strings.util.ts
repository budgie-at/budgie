export const sortUniqueStrings = <T extends string>(values: readonly T[]): readonly T[] => [...new Set(values)].sort();
