import { createHash } from 'node:crypto';

import { describe, expect, it } from '@effect/vitest';
import { strFromU8 } from 'fflate';

import { SYSTEM_FIELDS_DICTIONARY } from '../src/cloud-sync/constant/system-fields-dictionary.constant';
import { packSystemFields } from '../src/cloud-sync/utils/pack-system-fields.util';
import { unpackSystemFields } from '../src/cloud-sync/utils/unpack-system-fields.util';

const archive = btoa(
    strFromU8(SYSTEM_FIELDS_DICTIONARY, true).replace('00000000-0000-4000-8000-000000000000', '3f0c9a51-7be2-4d18-9c64-e1a85d27b4f6')
);

describe('packSystemFields', () => {
    it('shrinks a CloudKit archive at least twentyfold and restores it exactly', () => {
        const packed = packSystemFields(archive);

        expect(packed.length * 20).toBeLessThan(archive.length);
        expect(unpackSystemFields(packed)).toBe(archive);
    });

    it('restores an archive that does not resemble the dictionary', () => {
        const unknown = btoa(`bplist00${String.fromCharCode(...Array.from({ length: 256 }, (_, index) => index))}`);

        expect(unpackSystemFields(packSystemFields(unknown))).toBe(unknown);
    });

    it('leaves a value that is not an archive as it is', () => {
        expect(packSystemFields('not-an-archive')).toBe('not-an-archive');
        expect(unpackSystemFields('not-an-archive')).toBe('not-an-archive');
    });

    it('reads an archive stored before packing', () => {
        expect(unpackSystemFields(archive)).toBe(archive);
    });

    it('keeps the dictionary that every stored z1 value needs', () => {
        expect(createHash('sha256').update(SYSTEM_FIELDS_DICTIONARY).digest('hex')).toBe(
            '106ed60375ed84cb4e08652993267a3a6067eed46fe3bf83a75dd79c4ce52250'
        );
    });
});
