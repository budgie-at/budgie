import { expect, it } from '@effect/vitest';

import { buildYieldPayoutLabels } from '../src/yield/utils/build-yield-payout-labels.util';

it('titles a position-scoped payout with its date and subtitles it with its detail', () => {
    expect(
        buildYieldPayoutLabels({
            isMerged: false,
            isScoped: true,
            positionTitle: null,
            sourceTitle: '',
            baseTitle: 'Dividend',
            kindLabel: 'Dividend',
            dayLabel: 'Nov 1',
            scopedDetail: '0.0015 ETH',
            countLabel: ''
        })
    ).toEqual({ title: 'Nov 1', subtitle: '0.0015 ETH' });
});
