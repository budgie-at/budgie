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

import { isDefined } from '@rnw-community/shared';

import { FinanceEngineModule } from '../../../modules/finance-engine';
import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { toNativeCallError } from '../../@generic/utils/to-native-call-error.util';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';
import { FinanceChatModelRouter } from '../service/finance-chat-model-router.service';
import { FinanceChatSessionService } from '../service/finance-chat-session.service';
import { FinanceEngineNative } from '../service/finance-engine-native.service';
import { FinanceEngineService } from '../service/finance-engine.service';

import { financeQueryPortsLayer } from './finance-query-ports.layer';

import type { FinanceToolObservationInterface } from '@budgie/finance-chat';

const hostConfig = {
    defaultInstrument: DEFAULT_INSTRUMENT,
    defaultDecimalPlaces: DEFAULT_DECIMAL_PLACES
};

const nativeModule = FinanceEngineModule;
const financeChatHostConfigLayer = isDefined(nativeModule)
    ? Layer.effect(
          FinanceChatHostConfig,
          Effect.map(FinanceEngineService, engine => ({
              ...hostConfig,
              observeTool: (observation: FinanceToolObservationInterface) =>
                  engine.compareTool(observation).pipe(
                      Effect.flatMap(matches => (matches ? Effect.void : Effect.logWarning('Finance tool shadow mismatch'))),
                      Effect.catchCause(() => Effect.logWarning('Finance tool shadow comparison failed'))
                  )
          }))
      ).pipe(
          Layer.provide(FinanceEngineService.layer),
          Layer.provide(
              Layer.succeed(FinanceEngineNative, request =>
                  Effect.tryPromise({ try: () => nativeModule.runTool(request), catch: toNativeCallError })
              )
          )
      )
    : Layer.succeed(FinanceChatHostConfig, hostConfig);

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
