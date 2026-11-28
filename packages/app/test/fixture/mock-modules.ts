import * as Context from 'effect/Context';
import * as Layer from 'effect/Layer';

export const reactNativeModule = () => ({
    AppState: { currentState: 'background', addEventListener: () => ({ remove: () => undefined }) }
});

export const expoConstantsModule = () => ({ default: { expoConfig: { extra: {} } } });

export const tagModule = (name: string) => Object.assign(Context.Service<object>(`test/${name}`), { layer: Layer.empty });
