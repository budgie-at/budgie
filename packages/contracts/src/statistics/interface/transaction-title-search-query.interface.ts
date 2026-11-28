import type { LanguageEnum } from '../../@generic/enum/language.enum';
import type { TransactionFilterInterface } from '../../transaction/interface/transaction-filter.interface';

export interface TransactionTitleSearchQueryInterface {
    readonly filters: TransactionFilterInterface;
    readonly titleQuery: string;
    readonly defaultInstrumentId: number;
    readonly language: LanguageEnum;
    readonly limit: number;
}
