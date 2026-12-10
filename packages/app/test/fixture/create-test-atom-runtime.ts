import * as Contracts from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { inertDbLayer } from './inert-db-layer';

export const createTestAtomRuntime = <ROut, E>(
    buildLayer: (modules: {
        readonly Contracts: typeof Contracts;
        readonly Effect: typeof Effect;
        readonly Layer: typeof Layer;
    }) => Layer.Layer<ROut, E>
) => ({
    appAtomRuntime: Atom.context({ memoMap: Layer.makeMemoMapUnsafe() })(
        Layer.mergeAll(inertDbLayer, Reactivity.layer, buildLayer({ Contracts, Effect, Layer }))
    )
});
