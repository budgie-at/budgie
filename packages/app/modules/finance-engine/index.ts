import { NativeModule, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

declare class BudgieFinanceEngineModule extends NativeModule {
    runTool(request: string): Promise<string>;
}

const variant: unknown = Constants.expoConfig?.extra?.['appVariant'];

export const FinanceEngineModule =
    variant === 'development' || variant === 'preview' || variant === 'e2e'
        ? requireOptionalNativeModule<BudgieFinanceEngineModule>('BudgieFinanceEngine')
        : null;
