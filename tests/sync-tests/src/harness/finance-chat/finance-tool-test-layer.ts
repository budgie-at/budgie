import * as Layer from 'effect/Layer';

import { TestLayer } from '../scenario/test-runtime';

export const financeToolTestLayer = <Tool>(toolLayer: Layer.Layer<Tool>) => Layer.merge(toolLayer, TestLayer);
