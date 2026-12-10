import { financeQueryPortsLayer } from '@app/finance-chat/layer/finance-query-ports.layer';
import { DEFAULT_DECIMAL_PLACES } from '@app/i18n/constant/default-decimal-places.constant';
import { DEFAULT_INSTRUMENT } from '@app/settings/constants/default-instrument.constant';
import { ThemeModeEnum } from '@budgie/contracts';
import { FinanceChatHostConfig, FinanceChatSystemMode } from '@budgie/finance-chat';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { TestLayer } from '../scenario/test-runtime';

const financeChatHostConfigLayer = Layer.succeed(FinanceChatHostConfig, {
    defaultInstrument: DEFAULT_INSTRUMENT,
    defaultDecimalPlaces: DEFAULT_DECIMAL_PLACES
});

const financeChatSystemModeLayer = Layer.succeed(FinanceChatSystemMode, Effect.succeed(ThemeModeEnum.LIGHT));

const financeTestPortsLayer = Layer.mergeAll(financeQueryPortsLayer, financeChatHostConfigLayer, financeChatSystemModeLayer);

export const financeToolTestLayer = <Tool>(toolLayer: Layer.Layer<Tool, never, Layer.Success<typeof financeTestPortsLayer>>) =>
    Layer.merge(TestLayer, Layer.fresh(toolLayer).pipe(Layer.provide(financeTestPortsLayer)));
