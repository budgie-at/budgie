import type { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import type { FinancePeriod } from '../constant/finance-period-schema.constant';
import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceSpendingScopeInterface } from './finance-spending-scope.interface';
import type { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';

export interface FinanceDirectLookupInterface {
    readonly tool: FinanceChatToolEnum;
    readonly language: LanguageEnum;
    readonly starter?: boolean;
    readonly previous?: FinanceSpendingScopeInterface;
    readonly parameters: {
        readonly period?: FinancePeriod;
        readonly previousPeriod?: FinancePeriod;
        readonly kind?: SpendingKindEnum;
        readonly groupBy?: FinanceGroupByEnum;
        readonly filter?: string;
        readonly largest?: true;
    };
}
