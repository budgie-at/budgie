import { convertToMicroUnits } from '@budgie/contracts';

import { runRefundScenario } from '../seed/run-refund-scenario';

import { juneAt } from './june-at';

export const seedStarbucksRefund = runRefundScenario({
    expenseAmount: convertToMicroUnits(100),
    refundAmounts: [convertToMicroUnits(40)],
    title: 'STARBUCKS',
    expenseOperatedAt: juneAt(10)
});
