import { resolveSyncAccounts } from '@budgie/cloud-sync';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';

import type { FamilyZone } from './own-devices';
import type { OwnProgramInterface } from './own-program-state';
import type { SyncStoredCopyInterface } from '@budgie/cloud-sync';

const decodeEntryLines = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Array(Schema.Struct({ accountSyncId: Schema.NullOr(Schema.String) })))
);

const findDoc = (program: OwnProgramInterface, person: string, syncId: string) => {
    const stored = [...(program.zones.get(person)?.records ?? [])].map(([id, { record }]) => ({ id, ...record }));
    const accounts = new Map(stored.filter(({ recordType }) => recordType === 'Account').map(({ id, doc }) => [id, doc]));
    const wanted = stored.filter(({ id }) => id === syncId);

    return resolveSyncAccounts(
        new Map(wanted.map(({ id, doc }) => [id, doc])),
        new Map(wanted.map(({ id, recordType }) => [id, recordType])),
        accounts
    ).get(syncId);
};

const isAccountOpen = (program: OwnProgramInterface, zone: FamilyZone, record: SyncStoredCopyInterface, accountSyncId: string) => {
    if (program.isLate) {
        return program.everShared.has(accountSyncId);
    }

    const { member } = record.copy;
    const [person] = record.name.split('/');
    const own = program.zones.get(person)?.records;

    return (
        member === zone.records.get(`${person}/member`)?.record.copy.member &&
        own?.get('sharing')?.record.doc[accountSyncId]?.[0]['member'] === member &&
        !isDefined(findDoc(program, person, accountSyncId)?.['GONE']?.[0]['deletedAt'])
    );
};

const checkTransaction = (
    program: OwnProgramInterface,
    record: SyncStoredCopyInterface,
    value: NonNullable<SyncStoredCopyInterface['copy']['value']>,
    isOpen: (accountSyncId: string | null) => boolean
) => {
    const [person] = record.name.split('/');
    const doc = findDoc(program, person, record.name.slice(2));
    const lines = decodeEntryLines(`${value['entries']}`);
    const all = decodeEntryLines(`${doc?.['CORE']?.[0]['entries'] ?? '[]'}`);

    if (!isNotEmptyArray(lines) || !lines.every(line => isOpen(line.accountSyncId))) {
        program.flag('a private side is published', record.name, value);
    }

    if (all.some(line => !isOpen(line.accountSyncId)) && (value['title'] !== '' || value['comment'] !== '')) {
        program.flag('private text is published', record.name, value);
    }

    if (!program.isLate && doc?.['GONE']?.[0]['isRemoved'] === true) {
        program.flag('something deleted is published', record.name);
    }
};

const checkPublished = (program: OwnProgramInterface, zone: FamilyZone, record: SyncStoredCopyInterface) => {
    const { value } = record.copy;

    if (!isDefined(value)) {
        return;
    }

    const isOpen = (accountSyncId: string | null) => isString(accountSyncId) && isAccountOpen(program, zone, record, accountSyncId);

    if (record.recordType === 'Account' && !isOpen(record.name.slice(2))) {
        program.flag('a private account is published', record.name);
    }

    if (record.recordType === 'Transaction') {
        checkTransaction(program, record, value, isOpen);
    }
};

export const watchOwnFamily = (program: OwnProgramInterface, zone: FamilyZone) => {
    const save = zone.save.bind(zone);

    zone.save = (record, tag) => {
        const stored = save(record, tag);

        if (!isString(stored)) {
            checkPublished(program, zone, record);
        }

        return stored;
    };
};
