import { logAndContinue } from '@budgie/contracts';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

import type { UiThemeService } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export const runUiThemeAction = <A, E>(operation: Effect.Effect<A, E, UiThemeService>, failureTitle: string) =>
    appRuntime.runFork(logAndContinue(operation.pipe(toastOnFailure(failureTitle))));
