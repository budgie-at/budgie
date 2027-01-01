import { beforeEach, vi } from 'bun:test';

import {
    DEFAULT_SETTINGS,
    InstrumentRepository,
    LanguageEnum,
    PRECISION,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    RecurringSeriesSourceEnum,
    RecurringSeriesUserStateEnum,
    SettingsRepository
} from '@budgie/contracts';
import { RecurringService, type RecurringSeriesListItemInterface } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Notifications from 'expo-notifications';

import { RecurringReminderService } from '../src/recurring/service/recurring-reminder.service';
import { DEFAULT_INSTRUMENT } from '../src/settings/constants/default-instrument.constant';

import { inertDbLayer } from './fixture/inert-db-layer';

const notificationState = vi.hoisted(() => {
    const scheduled: {
        readonly identifier: string;
        readonly title: string;
        readonly body: string;
        readonly data: Record<string, unknown>;
    }[] = [];
    const permissionStatus: string = 'granted';

    return {
        permissionStatus,
        scheduled,
        getPermissionsCalls: 0,
        getAllScheduledCalls: 0,
        cancelCalls: 0,
        scheduleCalls: 0,
        setChannelCalls: 0
    };
});

vi.mock('@lingui/core', () => ({
    i18n: { _: (descriptor: { readonly message?: string }) => descriptor.message ?? '' }
}));
vi.mock('@lingui/core/macro', () => ({
    msg: (strings: TemplateStringsArray, ...values: unknown[]) => ({
        message: strings.reduce((acc, str, index) => `${acc}${str}${index < values.length ? String(values[index]) : ''}`, '')
    })
}));
vi.mock('expo-notifications', () => ({
    PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
    AndroidImportance: { DEFAULT: 3 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    getPermissionsAsync: () => {
        notificationState.getPermissionsCalls += 1;

        return Promise.resolve({ status: notificationState.permissionStatus });
    },
    getAllScheduledNotificationsAsync: () => {
        notificationState.getAllScheduledCalls += 1;

        return Promise.resolve(
            notificationState.scheduled.map(item => ({
                identifier: item.identifier,
                content: { title: item.title, body: item.body, data: item.data }
            }))
        );
    },
    cancelScheduledNotificationAsync: (identifier: string) => {
        notificationState.cancelCalls += 1;
        const index = notificationState.scheduled.findIndex(item => item.identifier === identifier);
        if (index !== -1) {
            notificationState.scheduled.splice(index, 1);
        }

        return Promise.resolve();
    },
    setNotificationChannelAsync: () => {
        notificationState.setChannelCalls += 1;

        return Promise.resolve();
    },
    scheduleNotificationAsync: (request: {
        readonly identifier: string;
        readonly content: { readonly title: string; readonly body: string; readonly data: Record<string, unknown> };
    }) => {
        notificationState.scheduleCalls += 1;
        notificationState.scheduled.push({
            identifier: request.identifier,
            title: request.content.title,
            body: request.content.body,
            data: request.content.data
        });

        return Promise.resolve(request.identifier);
    }
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const makeSeriesItem = (overrides: Partial<RecurringSeriesListItemInterface> = {}): RecurringSeriesListItemInterface => ({
    id: 7,
    title: 'Netflix',
    kind: RecurringSeriesKindEnum.EXPENSE,
    source: RecurringSeriesSourceEnum.MANUAL,
    userState: RecurringSeriesUserStateEnum.CONFIRMED,
    isActive: true,
    confidence: 100,
    cadenceUnit: RecurringCadenceUnitEnum.MONTH,
    cadenceInterval: 1,
    nextDate: new Date(2026, 10, 10),
    amount: 15 * PRECISION,
    nativeAmount: 15 * PRECISION,
    hasRate: true,
    monthlyEquivalent: 15 * PRECISION,
    alert: null,
    priceChange: null,
    categoryId: null,
    categoryTitle: null,
    categoryIcon: null,
    accountId: null,
    instrumentId: 1,
    endsAt: null,
    reminderDaysBefore: 1,
    linkedCount: 1,
    ...overrides
});

const makeLayer = (seriesRef: { current: RecurringSeriesListItemInterface[] }) =>
    Layer.effect(RecurringReminderService, RecurringReminderService.make).pipe(
        Layer.provideMerge(inertDbLayer),
        Layer.provide([
            Layer.mock(RecurringService)({ listSeries: () => Effect.sync(() => seriesRef.current) }),
            Layer.mock(SettingsRepository)({
                getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, language: LanguageEnum.EN, showCents: true })
            }),
            Layer.mock(InstrumentRepository)({ findById: () => Effect.succeed({ ...DEFAULT_INSTRUMENT, id: 1, symbol: '$' }) })
        ])
    );

describe('RecurringReminderService.reschedule', () => {
    beforeEach(() => {
        notificationState.permissionStatus = Notifications.PermissionStatus.GRANTED;
        notificationState.scheduled.splice(0);
        notificationState.getPermissionsCalls = 0;
        notificationState.getAllScheduledCalls = 0;
        notificationState.cancelCalls = 0;
        notificationState.scheduleCalls = 0;
        notificationState.setChannelCalls = 0;
    });

    it.effect('skips blanket cancel and reschedule when reminder plan fingerprint is unchanged and resets on changes or denial', () => {
        const now = new Date(2026, 10, 1, 8);
        const seriesRef = { current: [makeSeriesItem()] };

        return Effect.gen(function* () {
            const service = yield* RecurringReminderService;

            yield* service.reschedule(now);
            expect(notificationState.getAllScheduledCalls).toBe(1);
            expect(notificationState.scheduleCalls).toBe(1);

            yield* service.reschedule(now);
            expect(notificationState.getAllScheduledCalls).toBe(1);
            expect(notificationState.cancelCalls).toBe(0);
            expect(notificationState.scheduleCalls).toBe(1);

            seriesRef.current = [makeSeriesItem({ nativeAmount: 20 * PRECISION })];
            yield* service.reschedule(now);
            expect(notificationState.getAllScheduledCalls).toBe(2);
            expect(notificationState.cancelCalls).toBe(1);
            expect(notificationState.scheduleCalls).toBe(2);

            seriesRef.current = [];
            yield* service.reschedule(now);
            expect(notificationState.getAllScheduledCalls).toBe(3);
            expect(notificationState.cancelCalls).toBe(2);
            expect(notificationState.scheduleCalls).toBe(2);

            yield* service.reschedule(now);
            expect(notificationState.getAllScheduledCalls).toBe(3);
            expect(notificationState.cancelCalls).toBe(2);

            seriesRef.current = [makeSeriesItem()];
            yield* service.reschedule(now);
            expect(notificationState.scheduleCalls).toBe(3);

            notificationState.permissionStatus = Notifications.PermissionStatus.DENIED;
            yield* service.reschedule(now);
            expect(notificationState.cancelCalls).toBe(3);

            yield* service.reschedule(now);
            expect(notificationState.cancelCalls).toBe(3);

            notificationState.permissionStatus = Notifications.PermissionStatus.GRANTED;
            yield* service.reschedule(now);
            expect(notificationState.scheduleCalls).toBe(4);
        }).pipe(Effect.provide(makeLayer(seriesRef)));
    });
});
