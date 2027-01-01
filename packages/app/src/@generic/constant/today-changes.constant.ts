import { millisecondsInDay } from 'date-fns/constants';
import { addDays } from 'date-fns/addDays';
import { startOfDay } from 'date-fns/startOfDay';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';

import { appStateChanges } from './app-state-changes.constant';

const nextDayStart = (now: Date): number =>
    Math.min(startOfDay(addDays(now, 1)).getTime(), (Math.floor(now.getTime() / millisecondsInDay) + 1) * millisecondsInDay);

const sleepUntilNextDay = Effect.flatMap(DateTime.nowAsDate, now => Effect.sleep(nextDayStart(now) - now.getTime()));

export const todayChanges = Stream.concat(
    Stream.succeed('active'),
    Stream.filter(appStateChanges, state => state === 'active')
).pipe(
    Stream.switchMap(() =>
        Stream.concat(Stream.fromEffect(DateTime.nowAsDate), Stream.fromEffectRepeat(Effect.andThen(sleepUntilNextDay, DateTime.nowAsDate)))
    )
);
