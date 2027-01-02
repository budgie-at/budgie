import { FinanceChatToolEnum } from '@budgie/finance-chat';
import * as Schema from 'effect/Schema';

export const isFinanceChatTool = Schema.is(Schema.Enum(FinanceChatToolEnum));
