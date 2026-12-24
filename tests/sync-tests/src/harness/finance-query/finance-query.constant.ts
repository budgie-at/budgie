import { DEFAULT_INSTRUMENT } from '@app/settings/constants/default-instrument.constant';
import { DEFAULT_TRANSACTION_FILTER } from '@budgie/contracts';

export const FINANCE_NOW = new Date(2026, 5, 15, 12);

export const JUNE_PERIOD = { from: new Date(2026, 5, 1), to: new Date(2026, 5, 30, 23, 59, 59) };

export const JUNE_FILTERS = { ...DEFAULT_TRANSACTION_FILTER, date: JUNE_PERIOD };

export const DEFAULT_INSTRUMENT_ID = DEFAULT_INSTRUMENT.id;
