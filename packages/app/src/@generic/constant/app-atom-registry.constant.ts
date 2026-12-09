import * as AtomRegistry from 'effect/reactivity/AtomRegistry';

export const appAtomRegistry = AtomRegistry.make({ defaultIdleTTL: 30_000 });
