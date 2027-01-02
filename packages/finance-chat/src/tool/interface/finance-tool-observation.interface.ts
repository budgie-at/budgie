import type { FinanceToolRejectionEnum } from '../../engine/enum/finance-tool-rejection.enum';
import type { FinanceChatAskInterface } from '../../engine/interface/finance-chat-ask.interface';
import type { FinanceInsightRequestType } from '../../engine/interface/finance-insight-request.type';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export interface FinanceToolObservationInterface extends Pick<
    FinanceChatAskInterface,
    'question' | 'today' | 'baseCurrency' | 'baseCurrencySymbol'
> {
    readonly tool: string;
    readonly input: { readonly arguments: unknown } | { readonly argumentsJson: string };
    readonly insight: FinanceInsightRequestType | null;
    readonly result: FinanceToolResultInterface | FinanceToolRejectionEnum;
}
