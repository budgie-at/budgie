import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { FinanceToolset } from '../../engine/service/finance-toolset.service';
import { AccountBalancesTool } from '../service/account-balances-tool.service';
import { BudgetStatusTool } from '../service/budget-status-tool.service';
import { ComparePeriodsTool } from '../service/compare-periods-tool.service';
import { FindTransactionsTool } from '../service/find-transactions-tool.service';
import { NetWorthAndRunwayTool } from '../service/net-worth-and-runway-tool.service';
import { RecurringChargesTool } from '../service/recurring-charges-tool.service';
import { SpendingSummaryTool } from '../service/spending-summary-tool.service';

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
