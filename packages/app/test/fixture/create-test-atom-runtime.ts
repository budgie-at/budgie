import * as Contracts from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { appAtomRegistry } from '../../src/@generic/constant/app-atom-registry.constant';

import { inertDbLayer } from './inert-db-layer';

export const createTestAtomRuntime = <ROut, E>(
    buildLayer: (modules: {
        readonly Contracts: typeof Contracts;
        readonly Effect: typeof Effect;
        readonly Layer: typeof Layer;
    }) => Layer.Layer<ROut, E>
) => {
    const appAtomRuntime = Atom.context({ memoMap: Layer.makeMemoMapUnsafe() })(
        Layer.mergeAll(
            inertDbLayer,
            Reactivity.layer,
            Layer.mock(Contracts.SettingsRepository)({
                findWithDefaultInstrument: Effect.succeed({ ...Contracts.DEFAULT_SETTINGS, defaultInstrument: null })
            }),
            buildLayer({ Contracts, Effect, Layer })
        )
    );

    return { appAtomRuntime, bootAtomRuntime: appAtomRuntime };
};

export const readTestAtom = <A, B = A>(atom: Parameters<typeof appAtomRegistry.get<A>>[0], selector?: (value: A) => B) => {
    const value = appAtomRegistry.get(atom);

    return selector ? selector(value) : value;
};
