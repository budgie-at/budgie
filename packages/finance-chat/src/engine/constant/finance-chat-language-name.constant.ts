import { LanguageEnum } from '@budgie/contracts';

export const FINANCE_CHAT_LANGUAGE_NAME = {
    [LanguageEnum.EN]: 'English',
    [LanguageEnum.UK]: 'Ukrainian',
    [LanguageEnum.DE]: 'German',
    [LanguageEnum.FR]: 'French',
    [LanguageEnum.ES]: 'Spanish'
} as const satisfies Record<LanguageEnum, string>;
