import { YieldGroupEnum } from '@budgie/market';

import type { YieldGroupColorInterface } from '../interface/yield-group-color.interface';

export const YIELD_GROUP_COLOR: Readonly<Record<YieldGroupEnum, YieldGroupColorInterface>> = {
    [YieldGroupEnum.STAKING_EARN]: {
        accent: 'accent-chart-1',
        accentContrast: 'accent-chart-1-foreground',
        background: 'bg-chart-1',
        backgroundContrast: 'bg-chart-1-foreground'
    },
    [YieldGroupEnum.INTEREST]: {
        accent: 'accent-chart-5',
        accentContrast: 'accent-chart-5-foreground',
        background: 'bg-chart-5',
        backgroundContrast: 'bg-chart-5-foreground'
    },
    [YieldGroupEnum.DIVIDENDS]: {
        accent: 'accent-chart-3',
        accentContrast: 'accent-chart-3-foreground',
        background: 'bg-chart-3',
        backgroundContrast: 'bg-chart-3-foreground'
    },
    [YieldGroupEnum.DISTRIBUTIONS]: {
        accent: 'accent-chart-4',
        accentContrast: 'accent-chart-4-foreground',
        background: 'bg-chart-4',
        backgroundContrast: 'bg-chart-4-foreground'
    },
    [YieldGroupEnum.TAX]: {
        accent: 'accent-secondary-foreground',
        accentContrast: 'accent-secondary-foreground',
        background: 'bg-secondary-foreground',
        backgroundContrast: 'bg-secondary-foreground'
    }
};
