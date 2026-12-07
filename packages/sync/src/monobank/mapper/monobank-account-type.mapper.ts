import { SyncAccountTypeEnum } from '../../core/enum/sync-account-type.enum';

const monobankAccountTypeMap = new Map<string, SyncAccountTypeEnum>([
    ['black', SyncAccountTypeEnum.BLACK],
    ['white', SyncAccountTypeEnum.WHITE],
    ['platinum', SyncAccountTypeEnum.PLATINUM],
    ['iron', SyncAccountTypeEnum.IRON],
    ['fop', SyncAccountTypeEnum.FOP],
    ['madeInUkraine', SyncAccountTypeEnum.MADE_IN_UKRAINE],
    ['yellow', SyncAccountTypeEnum.YELLOW],
    ['eAid', SyncAccountTypeEnum.EAID]
]);

export const monobankAccountTypeMapper = (type: string | null | undefined): SyncAccountTypeEnum =>
    monobankAccountTypeMap.get(type ?? '') ?? SyncAccountTypeEnum.UNKNOWN;
