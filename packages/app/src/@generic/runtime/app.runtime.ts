import { BudgetRepository } from '@budgie/budget';
import {
    AccountBalanceRepository,
    AccountRepository,
    Db,
    makeLoggerLayer,
    SettingsRepository,
    StatisticsRepository
} from '@budgie/contracts';
import { RecurringDetectorVersion } from '@budgie/recurring';
import { installE2eFakeApi } from '@budgie/sync/e2e';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import * as Atom from 'effect/reactivity/Atom';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as References from 'effect/References';
import Constants from 'expo-constants';

import { BudgetProjectionService } from '../../budget/service/budget-projection.service';
import { recurringDetectionCheckStoreLayer } from '../../recurring/layer/recurring-detection-check-store.layer';
import { syncRequestSignerLayer } from '../../sync/layer/sync-request-signer.layer';
import { DatabaseChangeService } from '../drizzle/service/database-change.service';
import { DatabaseConnectionService } from '../drizzle/service/database-connection.service';
import { DatabaseMigrationService } from '../drizzle/service/database-migration.service';
import { LazyServiceScope } from '../service/lazy-service-scope.service';
import { isLoggingEnabled } from '../utils/is-logging-enabled.util';

import { appServicesLayer } from './app-services.layer';

if (Constants.expoConfig?.extra?.['appVariant'] === 'e2e') {
    installE2eFakeApi();
}

const appMemoMap = Layer.makeMemoMapUnsafe();

export const bootLoggerLayer = makeLoggerLayer(isLoggingEnabled());

const platformLayer = Layer.mergeAll(
    Layer.effect(
        Db,
        Effect.map(DatabaseConnectionService, databaseConnectionService => databaseConnectionService.db)
    ).pipe(Layer.provideMerge(DatabaseConnectionService.layer)),
    FetchHttpClient.layer,
    syncRequestSignerLayer,
    bootLoggerLayer,
    Layer.succeed(References.TracerEnabled, isLoggingEnabled()),
    Layer.succeed(RecurringDetectorVersion, Constants.expoConfig?.version ?? ''),
    recurringDetectionCheckStoreLayer,
    Layer.succeed(Layer.CurrentMemoMap, appMemoMap),
    Layer.effect(LazyServiceScope, Effect.scope),
    Layer.effect(
        Db.TransactionBoundary,
        Effect.map(DatabaseChangeService, databaseChangeService => databaseChangeService.transactionBoundary)
    ).pipe(Layer.provideMerge(DatabaseChangeService.layer))
).pipe(Layer.provideMerge(Reactivity.layer));

const appLayer = appServicesLayer.pipe(Layer.provideMerge(platformLayer));

const appAtomContext = Atom.context({ memoMap: appMemoMap });

export const appRuntime = ManagedRuntime.make(appLayer, { memoMap: appMemoMap });

const bootLayer = Layer.mergeAll(
    DatabaseMigrationService.layer,
    SettingsRepository.layer,
    AccountRepository.layer,
    AccountBalanceRepository.layer,
    BudgetRepository.layer,
    BudgetProjectionService.layer,
    StatisticsRepository.layer
).pipe(Layer.provideMerge(platformLayer));

export const bootAtomRuntime = appAtomContext(bootLayer);

export const appAtomRuntime = appRuntime.contextEffect.pipe(Layer.effectContext, appAtomContext);

export type AppServices = ManagedRuntime.ManagedRuntime.Services<typeof appRuntime>;
