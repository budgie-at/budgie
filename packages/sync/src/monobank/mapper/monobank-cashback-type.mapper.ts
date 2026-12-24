import { CashbackTypeEnum } from '../../core/enum/cashback-type.enum';

const monobankCashbackTypeMap = new Map<string, CashbackTypeEnum>([
    ['None', CashbackTypeEnum.NONE],
    ['UAH', CashbackTypeEnum.UAH],
    ['Miles', CashbackTypeEnum.MILES]
]);

export const monobankCashbackTypeMapper = (type: string | null | undefined): CashbackTypeEnum =>
    monobankCashbackTypeMap.get(type ?? '') ?? CashbackTypeEnum.NONE;
