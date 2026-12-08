const normalizePart = (value: string | number) => value.toString().replaceAll(/[^a-zA-Z0-9]+/gu, '_');

export const HomePageSelector = {
    TotalBalance: 'HomePage.TotalBalance',
    NetWorthButton: 'HomePage.NetWorthButton',
    NetWorthCollapsedButton: 'HomePage.NetWorthCollapsedButton',
    NetWorthValue: (value: string | number) => `HomePage.NetWorthValue.${normalizePart(value)}` as const,
    NetWorthValueCollapsed: (value: string | number) => `HomePage.NetWorthValueCollapsed.${normalizePart(value)}` as const
} as const;
