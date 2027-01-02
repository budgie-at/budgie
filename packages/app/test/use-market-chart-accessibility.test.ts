import { vi } from 'bun:test';

import { beforeEach, describe, expect, it } from '@effect/vitest';

vi.mock('react', () => ({ useEffect: vi.fn(), useEffectEvent: (callback: () => void) => callback }));
vi.mock('@effect/atom-react/Hooks', () => ({ useAtomValue: () => ({ symbol: '$' }) }));
vi.mock('@lingui/react/macro', () => ({
    useLingui: () => ({
        t: (strings: TemplateStringsArray, ...values: string[]) =>
            strings.reduce((result, part, index) => result + part + (values[index] ?? ''), '')
    })
}));
vi.mock('../src/settings/constants/settings-atoms.constant', () => ({ defaultInstrumentAtom: null }));
vi.mock('../src/i18n/hook/use-format-date.hook', () => ({
    useFormatDate: () => ({ formatDayAndMonthAndYear: () => 'live date' })
}));
vi.mock('../src/market-data/hook/use-market-chart-value-formatter.hook', () => ({
    useMarketChartValueFormatter: () => ({ isMasked: false, format: (value: number, symbol: string) => `${symbol}${value}` })
}));

import { MarketChartValueKindEnum } from '../src/market-data/enum/market-chart-value-kind.enum';
import { useMarketChartAccessibility } from '../src/market-data/hook/use-market-chart-accessibility.hook';

const handleSelect = vi.fn();
const savings = [
    { price: -50, priceDate: '2026-04-01', readout: { label: 'April 2026', value: '-€50.00' } },
    { price: 0, priceDate: '2026-05-01', readout: { label: 'May 2026', value: '€0.00' } },
    { price: 20, priceDate: '2026-06-01', readout: { label: 'June 2026 (month to date)', value: '+€20.00' } }
];
const prices = savings.map(({ price, priceDate }, index) => ({ price, priceDate, isEstimated: index === savings.length - 1 }));
const readSavings = (selectedIndex: number | null) =>
    useMarketChartAccessibility(savings, 'April – June', selectedIndex, handleSelect, MarketChartValueKindEnum.SAVINGS);

describe('useMarketChartAccessibility', () => {
    beforeEach(() => void handleSelect.mockClear());

    it('describes savings with the labels stored on the points, never the live currency', () => {
        expect(readSavings(null).accessibilityLabel).toBe(
            'Actual savings chart, April – June, from minus €50.00 to +€20.00, high +€20.00, low minus €50.00'
        );
    });

    it('announces the month, its partial status and the amount, with a deficit in words', () => {
        expect(readSavings(0).accessibilityValue.text).toBe('April 2026, minus €50.00');
        expect(readSavings(1).accessibilityValue.text).toBe('May 2026, €0.00');
        expect(readSavings(null).accessibilityValue.text).toBe('June 2026 (month to date), +€20.00');
    });

    it('steps through the months and stops at both ends', () => {
        readSavings(null).onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
        readSavings(0).onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
        readSavings(2).onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });

        expect(handleSelect.mock.calls).toEqual([[1], [0], [2]]);
    });

    it('keeps the live formats and the estimate notice of the other modes', () => {
        const netWorth = useMarketChartAccessibility(prices, '1Y', null, handleSelect, MarketChartValueKindEnum.NET_WORTH);

        expect(netWorth.accessibilityLabel).toBe('Net worth chart, 1Y, from $-50 to $20, high $20, low $-50');
        expect(netWorth.accessibilityValue.text).toBe('live date, $20, estimated');
    });
});
