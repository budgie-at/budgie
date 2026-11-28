import { FinanceToolset } from '@budgie/ai';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { AccountBalancesTool } from '../tool/account-balances-tool.service';
import { BudgetStatusTool } from '../tool/budget-status-tool.service';
import { ComparePeriodsTool } from '../tool/compare-periods-tool.service';
import { FindTransactionsTool } from '../tool/find-transactions-tool.service';
import { NetWorthAndRunwayTool } from '../tool/net-worth-and-runway-tool.service';
import { RecurringChargesTool } from '../tool/recurring-charges-tool.service';
import { SpendingSummaryTool } from '../tool/spending-summary-tool.service';

export const financeToolsetLayer = Layer.effect(
    FinanceToolset,
    Effect.all([
        SpendingSummaryTool,
        ComparePeriodsTool,
        FindTransactionsTool,
        BudgetStatusTool,
        RecurringChargesTool,
        AccountBalancesTool,
        NetWorthAndRunwayTool
    ])
).pipe(
    Layer.provide([
        SpendingSummaryTool.layer,
        ComparePeriodsTool.layer,
        FindTransactionsTool.layer,
        BudgetStatusTool.layer,
        RecurringChargesTool.layer,
        AccountBalancesTool.layer,
        NetWorthAndRunwayTool.layer
    ])
);
