import { NativeModule, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

declare class BudgieFinanceEngineModule extends NativeModule {
    runTool(request: string): Promise<string>;
}

export const FinanceEngineModule =
    Constants.expoConfig?.extra?.['appVariant'] === 'production'
        ? null
        : requireOptionalNativeModule<BudgieFinanceEngineModule>('BudgieFinanceEngine');
