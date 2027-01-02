import { LanguageEnum } from '@budgie/contracts';

export const FINANCE_TABLE_CLARIFICATION = {
    [LanguageEnum.EN]: 'I don’t have verified rows for that table. Ask for spending by category, your budget, upcoming bills or six months of savings.',
    [LanguageEnum.UK]: 'Для цієї таблиці немає перевірених даних. Запитайте про витрати за категоріями, бюджет, найближчі рахунки або заощадження за шість місяців.',
    [LanguageEnum.DE]: 'Für diese Tabelle fehlen bestätigte Daten. Frag nach Ausgaben je Kategorie, deinem Budget, fälligen Rechnungen oder sechs Monaten Ersparnissen.',
    [LanguageEnum.FR]: 'Je n’ai pas de données vérifiées pour ce tableau. Demandez les dépenses par catégorie, le budget, les factures à venir ou six mois d’épargne.',
    [LanguageEnum.ES]: 'No tengo datos verificados para esa tabla. Pregunta por gastos por categoría, tu presupuesto, próximas facturas o los ahorros de seis meses.'
} satisfies Record<LanguageEnum, string>;
