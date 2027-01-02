import { LanguageEnum } from '@budgie/contracts';

export const FINANCE_TABLE_CLARIFICATION = {
    [LanguageEnum.EN]:
        'What would you like in a table? I can show spending by category or month, your budget, upcoming bills or savings for the last six months.',
    [LanguageEnum.UK]:
        'Що показати в таблиці? Можу показати витрати за категоріями або місяцями, бюджет, найближчі рахунки чи заощадження за останні шість місяців.',
    [LanguageEnum.DE]:
        'Was möchtest du als Tabelle sehen? Ich kann Ausgaben nach Kategorie oder Monat, dein Budget, fällige Rechnungen oder deine Ersparnisse der letzten sechs Monate zeigen.',
    [LanguageEnum.FR]:
        'Que souhaitez-vous voir dans un tableau ? Je peux afficher vos dépenses par catégorie ou par mois, votre budget, vos factures à venir ou votre épargne des six derniers mois.',
    [LanguageEnum.ES]:
        '¿Qué quieres ver en una tabla? Puedo mostrar tus gastos por categoría o por mes, tu presupuesto, tus próximas facturas o tus ahorros de los últimos seis meses.'
} satisfies Record<LanguageEnum, string>;
