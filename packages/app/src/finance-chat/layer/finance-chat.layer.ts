import { FinanceChatModel, FinanceChatService } from '@budgie/ai';
import * as Layer from 'effect/Layer';

import { FinanceChatModelRouter } from '../service/finance-chat-model-router.service';

import { financeToolsetLayer } from './finance-toolset.layer';

const financeChatModelLayer = Layer.effect(FinanceChatModel, FinanceChatModelRouter).pipe(Layer.provide(FinanceChatModelRouter.layer));

export const financeChatLayer = FinanceChatService.layer.pipe(Layer.provide([financeChatModelLayer, financeToolsetLayer]));
