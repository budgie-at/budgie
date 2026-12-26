import { and, count, eq, getTableName } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { TRANSLATION_RESET } from '../constant/translation-reset.constant';
import { Db } from '../service/db.service';

import { activeWhere } from './active-where.util';
import { untranslatedWhere } from './untranslated-where.util';

import type { TranslatableTableInterface } from '../interface/translatable-table.interface';

export const makeTranslatableRepository = (table: TranslatableTableInterface) => ({
    findUntranslated: Effect.fn('TranslatableRepository.findUntranslated')(function* (limit: number) {
        const rows = yield* Db.query(db =>
            db
                .select({ id: table.id, title: table.title })
                .from(table)
                .where(untranslatedWhere(table.titleEn, table.deletedAt))
                .limit(limit)
        );

        return rows.map(row => ({ id: Number(row.id), title: String(row.title) }));
    }),
    countUntranslated: Db.query(db =>
        db.select({ value: count() }).from(table).where(untranslatedWhere(table.titleEn, table.deletedAt))
    ).pipe(Effect.map(([row]) => row.value)),
    countAll: Db.query(db => db.select({ value: count() }).from(table).where(activeWhere(table.deletedAt))).pipe(
        Effect.map(([row]) => row.value)
    ),
    resetAllTranslations: Db.query(db => db.update(table).set(TRANSLATION_RESET).where(activeWhere(table.deletedAt))),
    updateTranslation: (id: number, titleEn: string, titleTags: string) =>
        Db.query(db => db.update(table).set({ titleEn, titleTags, tagsGeneratedAt: new Date() }).where(eq(table.id, id))).pipe(
            Effect.asVoid
        ),
    updateTranslationForTitle: (id: number, title: string, titleEn: string, titleTags: string) =>
        Db.query(db =>
            db
                .update(table)
                .set({ titleEn, titleTags, tagsGeneratedAt: new Date() })
                .where(and(eq(table.id, id), eq(table.title, title)))
        ).pipe(Effect.asVoid),
    findCopyId: (id: number) =>
        Db.unsafeRead<{ readonly id: number }>(
            `SELECT copy.id FROM ${getTableName(table)} source INNER JOIN ${getTableName(table)} copy ON copy.sync_zone <> source.sync_zone
                AND (copy.sync_id = source.sync_id OR (copy.title = source.title AND copy.created_at = source.created_at)) WHERE source.id = ?`,
            [id]
        ).pipe(Effect.map(rows => (rows.length === 1 ? rows[0].id : null))),
    clearTranslation: (id: number) => Db.query(db => db.update(table).set(TRANSLATION_RESET).where(eq(table.id, id))).pipe(Effect.asVoid)
});
