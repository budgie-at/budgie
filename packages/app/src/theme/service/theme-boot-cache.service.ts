import { ResolvedThemeJsonSchema } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import { File, Paths } from 'expo-file-system';

import type { ResolvedThemeInterface } from '@budgie/contracts';

export class ThemeBootCacheService extends Context.Service<ThemeBootCacheService>()('@budgie/app/ThemeBootCacheService', {
    make: Effect.sync(() => {
        const cacheFile = () => new File(Paths.document, 'theme-boot-cache.json');

        return {
            read: Effect.try({
                try: () => {
                    const file = cacheFile();

                    return file.exists ? Option.getOrNull(Schema.decodeOption(ResolvedThemeJsonSchema)(file.textSync())) : null;
                },
                catch: () => null
            }).pipe(Effect.orElseSucceed(() => null)),
            write: Effect.fn('ThemeBootCacheService.write')(function* (theme: ResolvedThemeInterface) {
                const encodedTheme = yield* Schema.encodeEffect(ResolvedThemeJsonSchema)(theme).pipe(Effect.orDie);

                yield* Effect.sync(() => {
                    const file = cacheFile();

                    file.create({ overwrite: true });
                    file.writeSync(encodedTheme);
                });
            })
        };
    })
}) {
    static readonly layer = Layer.effect(ThemeBootCacheService, ThemeBootCacheService.make);
}
