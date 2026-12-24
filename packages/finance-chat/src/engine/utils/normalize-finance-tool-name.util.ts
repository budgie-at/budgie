const NAME_EDGE_PATTERN = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const NAME_SEPARATOR_PATTERN = /[\s-]+/gu;

export const normalizeFinanceToolName = (name: string): string =>
    name.replaceAll(NAME_EDGE_PATTERN, '').toUpperCase().replaceAll(NAME_SEPARATOR_PATTERN, '_');
