import { LanguageEnum } from '@budgie/contracts';

export const FINANCE_INSIGHT_CLARIFICATION = {
    [LanguageEnum.EN]:
        'Please ask the full question again with the month or months. For a spending cut, include one category and the percentage to reduce it by.',
    [LanguageEnum.UK]:
        'Повторіть запитання повністю та вкажіть місяць або місяці. Для скорочення витрат зазначте одну категорію та відсоток зменшення.',
    [LanguageEnum.DE]:
        'Bitte stelle die vollständige Frage mit dem Monat oder den Monaten erneut. Nenne bei einer Kürzung eine Kategorie und den Prozentsatz, um den die Ausgaben sinken sollen.',
    [LanguageEnum.FR]:
        'Reformulez la question complète en précisant le ou les mois. Pour une réduction des dépenses, indiquez une catégorie et le pourcentage de réduction.',
    [LanguageEnum.ES]:
        'Vuelve a hacer la pregunta completa con el mes o los meses. Para reducir gastos, indica una categoría y el porcentaje de reducción.'
} satisfies Record<LanguageEnum, string>;
