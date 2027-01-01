import type { InstrumentTypeEnum, LanguageEnum } from '@budgie/contracts';

export interface FinanceToolContextInterface {
    readonly now: Date;
    readonly language: LanguageEnum;
    readonly instrumentId: number;
    readonly symbol: string;
    readonly currencyCode: string;
    readonly isRunwayCryptoIncluded: boolean;
    readonly formatPlanAmount: (microUnits: number) => string;
    readonly formatAmount: (microUnits: number, symbol?: string, instrumentType?: InstrumentTypeEnum | null) => string;
}
