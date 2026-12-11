import { AccountEntityTable, DEFAULT_SETTINGS, InstrumentEntityTable, SettingsEntityTable, SettingsRepository } from '@budgie/contracts';
import { getTableName } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import * as Struct from 'effect/Struct';

import { isDefined } from '@rnw-community/shared';

import { bootAtomRuntime } from '../../@generic/runtime/app.runtime';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';

import { DEFAULT_INSTRUMENT } from './default-instrument.constant';

export const settingsResultAtom = bootAtomRuntime.factory
    .withReactivity([getTableName(SettingsEntityTable), getTableName(InstrumentEntityTable)])(
        bootAtomRuntime.atom(Effect.flatMap(SettingsRepository, settingsRepository => settingsRepository.findWithDefaultInstrument))
    )
    .pipe(Atom.setIdleTTL(30_000));

export const defaultInstrumentResultAtom = Atom.map(
    settingsResultAtom,
    AsyncResult.map(settings => settings?.defaultInstrument ?? null)
);

export const defaultAccountResultAtom = databaseQueryAtom(
    [SettingsEntityTable, AccountEntityTable],
    Effect.flatMap(SettingsRepository, settingsRepository => settingsRepository.findDefaultAccount)
);

export const isSettingsLoadingAtom = Atom.make(get => AsyncResult.isInitial(get(settingsResultAtom)));

export const settingsAtom = Atom.map(settingsResultAtom, result => {
    const value = AsyncResult.getOrElse(result, () => null);

    return isDefined(value) ? Struct.omit(value, ['defaultInstrument']) : DEFAULT_SETTINGS;
}).pipe(Atom.withEquality(Equal.equals));

export const decimalPlacesAtom = Atom.map(settingsAtom, settings => (settings.showCents ? DEFAULT_DECIMAL_PLACES : 0));

export const defaultInstrumentAtom = Atom.map(
    defaultInstrumentResultAtom,
    result => AsyncResult.getOrElse(result, () => null) ?? DEFAULT_INSTRUMENT
).pipe(Atom.withEquality(Equal.equals));

export const defaultAccountAtom = Atom.map(defaultAccountResultAtom, result => AsyncResult.getOrElse(result, () => null)).pipe(
    Atom.withEquality(Equal.equals)
);

export const defaultInstrumentIdAtom = Atom.map(defaultInstrumentAtom, instrument => instrument.id);
