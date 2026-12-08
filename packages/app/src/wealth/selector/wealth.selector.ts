export const WealthSelector = {
    Page: 'Wealth.Page',
    Value: 'Wealth.Value',
    Change: 'Wealth.Change',
    Chart: 'Wealth.Chart',
    ChartEmpty: 'Wealth.ChartEmpty',
    Range: (range: string) => `Wealth.Range.${range}` as const,
    Assets: 'Wealth.Assets',
    Liabilities: 'Wealth.Liabilities'
} as const;
