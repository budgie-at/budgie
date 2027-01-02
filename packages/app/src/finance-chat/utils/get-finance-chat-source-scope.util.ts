import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

const HEADING_SEPARATOR = / · |\n/u;

export const getFinanceChatSourceScope = (
    { table, periods, resolvedNames }: Pick<FinanceChatSourceInterface, 'table' | 'periods' | 'resolvedNames'>,
    heading: string
): { readonly periods: FinanceChatSourceInterface['periods']; readonly names: readonly string[] } => {
    if (table !== true) {
        return { periods, names: resolvedNames };
    }

    const headingParts = heading.split(HEADING_SEPARATOR);

    return { periods: [], names: resolvedNames.filter(name => !headingParts.includes(name)) };
};
