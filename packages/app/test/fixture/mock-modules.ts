import * as Context from 'effect/Context';
import * as Layer from 'effect/Layer';

export const tagModule = (name: string) => Object.assign(Context.Service<object>(`test/${name}`), { layer: Layer.empty });
