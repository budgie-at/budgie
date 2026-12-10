import * as Effect from 'effect/Effect';

import { ThemeBootCacheService } from '../service/theme-boot-cache.service';

export const BOOT_THEME = Effect.runSync(
    Effect.flatMap(ThemeBootCacheService, themeBootCacheService => themeBootCacheService.read).pipe(
        Effect.provide(ThemeBootCacheService.layer)
    )
);
