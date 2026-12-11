import { UiThemeService, logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type * as Context from 'effect/Context';

export const runUiThemeAction = <A, E>(
    select: (uiThemeService: Context.Service.Shape<typeof UiThemeService>) => Effect.Effect<A, E, AppServices>,
    failureTitle: string
) => appRuntime.runFork(logAndContinue(Effect.flatMap(UiThemeService, select).pipe(toastOnFailure(failureTitle))));
