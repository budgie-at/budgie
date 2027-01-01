import { LanguageEnum } from '@budgie/contracts';

export const FINANCE_PERIOD_CLARIFICATION = {
    [LanguageEnum.EN]: 'Which month and spending should I look up?',
    [LanguageEnum.UK]: 'За який місяць і які витрати показати?',
    [LanguageEnum.DE]: 'Für welchen Monat und welche Ausgaben soll ich nachsehen?',
    [LanguageEnum.FR]: 'Quel mois et quelles dépenses souhaitez-vous consulter ?',
    [LanguageEnum.ES]: '¿Qué mes y qué gastos quieres consultar?'
} satisfies Record<LanguageEnum, string>;
