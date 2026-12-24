import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';

test('54 wealth net worth history', { tags: ['accounts'] }, async ({ budgie }) => {
    const { ctx } = budgie;

    await budgie.start({ fixture: '25.db' });

    await b.phase('the Home total opens the Wealth screen', async () => {
        await b.tapId(ctx, 'HomePage.NetWorthButton');
        await b.expectId(ctx, 'Wealth.Page', 10_000);
    });

    await b.phase('the Wealth screen shows the net worth chart and its range control', async () => {
        await b.expectId(ctx, 'Wealth.Chart', 10_000);
        await b.expectId(ctx, 'Wealth.Range.YEAR_TO_DATE');
        await b.tapId(ctx, 'Wealth.Range.ALL');
        await b.expectId(ctx, 'Wealth.Value');
    });

    await b.phase('back returns to Home', async () => {
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, 'HomePage.NetWorthButton', 10_000);
    });
});
