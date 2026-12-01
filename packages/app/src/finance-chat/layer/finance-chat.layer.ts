import {
    FinanceChatConversationService,
    FinanceChatHostConfig,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatSessionPort,
    financeToolsetLayer
} from '@budgie/finance-chat';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { financeQueryPortsLayer } from '../../finance-query/layer/finance-query-ports.layer';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';
import { FinanceChatModelRouter } from '../service/finance-chat-model-router.service';
import { FinanceChatSessionService } from '../service/finance-chat-session.service';

const financeChatHostConfigLayer = Layer.succeed(FinanceChatHostConfig, {
    defaultInstrument: DEFAULT_INSTRUMENT,
    defaultDecimalPlaces: DEFAULT_DECIMAL_PLACES
});

const financeChatSessionPortLayer = Layer.effect(
    FinanceChatSessionPort,
    Effect.map(FinanceChatSessionService, session => () => session.open())
).pipe(Layer.provide(FinanceChatSessionService.layer));

const financeChatModelLayer = Layer.effect(FinanceChatModel, FinanceChatModelRouter).pipe(Layer.provide(FinanceChatModelRouter.layer));

const financeChatProvidedToolsetLayer = financeToolsetLayer.pipe(Layer.provide([financeQueryPortsLayer, financeChatHostConfigLayer]));

export const financeChatLayer = Layer.mergeAll(FinanceChatService.layer, FinanceChatConversationService.layer).pipe(
    Layer.provide([
        financeChatModelLayer,
        financeChatProvidedToolsetLayer,
        financeChatHostConfigLayer,
        financeChatSessionPortLayer,
        Layer.succeed(AtomRegistry.AtomRegistry, appAtomRegistry)
    ])
);
