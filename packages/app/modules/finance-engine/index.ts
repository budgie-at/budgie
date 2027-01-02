import { NativeModule, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

declare class BudgieFinanceEngineModule extends NativeModule {
    runTool(request: string): Promise<string>;
}

export const FinanceEngineModule =
    (typeof __DEV__ !== 'undefined' && __DEV__) ||
    Constants.expoConfig?.extra?.['appVariant'] === 'development' ||
    process.env.NODE_ENV === 'test'
        ? requireOptionalNativeModule<BudgieFinanceEngineModule>('BudgieFinanceEngine')
        : null;
