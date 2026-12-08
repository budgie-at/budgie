import { SpendingKindEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

import { FINANCE_TOOL_ARGUMENT } from './finance-tool-text.constant';

export const SpendingKindArgumentSchema = Schema.optionalKey(
    Schema.Enum(SpendingKindEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.KIND })
);
