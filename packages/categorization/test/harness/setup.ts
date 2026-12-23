import { beforeEach } from 'bun:test';

import { resetTestDb } from '@budgie-at/test-kit';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { backupDatabasePath, testDb } from './test-context';

beforeEach(() => (isDefined(backupDatabasePath) ? undefined : Effect.runPromise(resetTestDb(testDb))));
