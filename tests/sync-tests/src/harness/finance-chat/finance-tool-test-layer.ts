import { financeQueryPortsLayer } from '@app/finance-query/layer/finance-query-ports.layer';
import { DEFAULT_DECIMAL_PLACES } from '@app/i18n/constant/default-decimal-places.constant';
import { DEFAULT_INSTRUMENT } from '@app/settings/constants/default-instrument.constant';
import { FinanceChatHostConfig } from '@budgie/finance-chat';
import * as Layer from 'effect/Layer';

import { TestLayer } from '../scenario/test-runtime';

const financeChatHostConfigLayer = Layer.succeed(FinanceChatHostConfig, {
    defaultInstrument: DEFAULT_INSTRUMENT,
    defaultDecimalPlaces: DEFAULT_DECIMAL_PLACES
});

const financeTestPortsLayer = Layer.mergeAll(financeQueryPortsLayer, financeChatHostConfigLayer);

export const financeToolTestLayer = <Tool>(toolLayer: Layer.Layer<Tool, never, Layer.Success<typeof financeTestPortsLayer>>) =>
    Layer.merge(TestLayer, Layer.fresh(toolLayer).pipe(Layer.provide(financeTestPortsLayer)));
