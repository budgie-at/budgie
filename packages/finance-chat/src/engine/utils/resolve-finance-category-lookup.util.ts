import { SpendingKindEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinancePeriodEnum } from '../enum/finance-period.enum';

import type { FINANCE_LOOKUP_LOCALES } from '../constant/finance-lookup-locales.constant';
import type { FinanceDirectLookupInterface } from '../interface/finance-direct-lookup.interface';

export const resolveFinanceCategoryLookup = (
    topic: string,
    { language, patterns, range, periods }: (typeof FINANCE_LOOKUP_LOCALES)[number],
    table: boolean
): FinanceDirectLookupInterface | null => {
    const [match, extra] = topic.matchAll(range);
    const categories = patterns.categories.exec(topic.replace(range, '').trim());

    if (!isDefined(categories) || isDefined(extra) || (!table && !isDefined(categories.at(1)))) {
        return null;
    }

    const period = isDefined(match) ? periods.get(match[0].trim().toLowerCase()) : FinancePeriodEnum.THIS_MONTH;

    return isDefined(period)
        ? {
              tool: FinanceChatToolEnum.SPENDING_SUMMARY,
              language,
              parameters: { period, groupBy: FinanceGroupByEnum.CATEGORY, kind: SpendingKindEnum.EXPENSE }
          }
        : null;
};
