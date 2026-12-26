import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { HOUSEHOLD_LABEL_REFERENCES } from '../constant/household-label-references.constant';

import type { HouseholdLabeledRowInterface } from '../interface/household-labeled-row.interface';

const LABEL_OWNERS: Readonly<Record<string, readonly [string, string, string]>> = {
    budgets: ['budgets', 'id', 'budgets'],
    budget_category_limits: ['budgets', 'budget_id', 'budget_category_limits'],
    budget_sinking_funds: ['budgets', 'budget_id', 'budget_sinking_funds'],
    budget_limit_changes: ['budgets', 'budget_id', 'budget_category_limits'],
    rule_actions: ['rules', 'rule_id', 'rule_actions']
};

const joinNewLabel = (owner: string, changed: string, label: string) =>
    `INNER JOIN sync_outbox unsent ON unsent.sync_zone = ${owner}.sync_zone AND unsent.sync_id = ${owner}.sync_id
        AND unsent.operation = 'SAVE' AND instr(unsent.changed_columns, '"${changed}"') > 0
    INNER JOIN sync_record synced ON synced.sync_zone = ${owner}.sync_zone AND synced.sync_id = ${owner}.sync_id
        AND instr(synced.payload, ${label}.sync_id) = 0`;

export const makeHouseholdLabelQueries = () => {
    const select = <T extends object>(sqlText: string, params: readonly (string | number)[] = []) => Db.unsafeRead<T>(sqlText, [...params]);

    const execute = (tables: readonly string[], sqlText: string, params: readonly (string | number | null)[] = []) =>
        Db.mutation(
            { type: 'update', tables: [...tables] },
            Db.query(db => db.$client.unsafe(sqlText, [...params]))
        );

    return {
        select,
        execute,
        findLabeledRow: (tableName: string, id: number) =>
            select<HouseholdLabeledRowInterface>(
                `SELECT id, sync_id AS syncId, sync_zone AS syncZone, ${tableName === 'categories' ? 'parent_id' : 'NULL'} AS parentId, ${tableName === 'categories' ? 'is_default' : '0'} AS isDefault, title
                    FROM "${tableName}" WHERE id = ?`,
                [id]
            ).pipe(Effect.map(rows => rows.at(0) ?? null)),
        findLabeledIdsInZone: (tableName: string, zone: string) =>
            select<{ readonly id: number }>(`SELECT id FROM "${tableName}" WHERE sync_zone = ? ORDER BY id`, [zone]).pipe(
                Effect.map(rows => rows.map(({ id }) => id))
            ),
        repointLabelReferences: (tableName: string, fromId: number, toId: number) =>
            Effect.forEach(
                HOUSEHOLD_LABEL_REFERENCES[tableName] ?? [],
                ([referencingTable, column]) =>
                    execute([referencingTable], `UPDATE OR IGNORE "${referencingTable}" SET ${column} = ? WHERE ${column} = ?`, [
                        toId,
                        fromId
                    ]),
                { discard: true }
            ),
        findNewPersonalLabels: (tableName: string) =>
            Effect.forEach(
                (HOUSEHOLD_LABEL_REFERENCES[tableName] ?? []).filter(([referencingTable]) => referencingTable in LABEL_OWNERS),
                ([referencingTable, column]) => {
                    const [ownerTable, ownerColumn, usingTable] = LABEL_OWNERS[referencingTable];

                    return select<{ readonly id: number; readonly labelId: number }>(
                        `SELECT r.id AS id, r.${column} AS labelId FROM "${referencingTable}" r INNER JOIN "${tableName}" l ON l.id = r.${column}
                            INNER JOIN "${ownerTable}" o ON o.id = r.${ownerColumn}
                            ${joinNewLabel('o', ownerColumn === 'id' ? column : referencingTable, 'l')}
                            WHERE o.sync_zone = ? AND l.sync_zone = ? AND o.deleted_at IS NULL
                                AND EXISTS (SELECT 1 FROM "${usingTable}" used INNER JOIN "${tableName}" named ON named.id = used.${column}
                                    WHERE used.${ownerColumn} = o.id AND used.deleted_at IS NULL AND named.title = l.title)`,
                        [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
                    ).pipe(Effect.map(rows => rows.map(row => ({ ...row, referencingTable, column }))));
                }
            ).pipe(Effect.map(parts => parts.flat())),
        findNewPersonalSeries: select<{ readonly id: number }>(
            `SELECT DISTINCT s.id AS id FROM budgets b INNER JOIN budget_sinking_funds f ON f.budget_id = b.id
                INNER JOIN recurring_series s ON s.id = f.recurring_series_id
                ${joinNewLabel('b', 'budget_sinking_funds', 's')}
                LEFT JOIN categories c ON c.id = s.category_id
                WHERE b.sync_zone = ?1 AND s.sync_zone = ?2 AND b.deleted_at IS NULL AND f.deleted_at IS NULL
                    AND (c.id IS NULL OR (c.id = f.category_id AND instr(synced.payload, c.sync_id) = 0)
                        OR EXISTS (SELECT 1 FROM categories known WHERE known.sync_zone = ?1 AND known.sync_id = c.sync_id))
                    AND NOT EXISTS (SELECT 1 FROM recurring_series merged WHERE merged.sync_zone = s.sync_zone AND merged.kind = s.kind
                        AND merged.merchant_key = s.merchant_key AND merged.period_days = s.period_days
                        AND instr(synced.payload, merged.sync_id) > 0)`,
            [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
        ).pipe(Effect.map(rows => rows.map(({ id }) => id))),
        findUnsentDeletedRows: select<{ readonly tableName: string; readonly id: number }>(
            [
                ['budget_category_limits', 'category_id', 'categories'],
                ['budget_sinking_funds', 'category_id', 'categories'],
                ['budget_sinking_funds', 'recurring_series_id', 'recurring_series']
            ]
                .map(
                    ([tableName, column, labelTable]) =>
                        `SELECT '${tableName}' AS tableName, r.id AS id FROM "${tableName}" r INNER JOIN "${labelTable}" l ON l.id = r.${column}
                            INNER JOIN budgets b ON b.id = r.budget_id
                            INNER JOIN sync_record synced ON synced.sync_zone = b.sync_zone AND synced.sync_id = b.sync_id
                            WHERE r.deleted_at IS NOT NULL AND b.sync_zone = ?1 AND l.sync_zone = ?2 AND instr(synced.payload, r.sync_id) = 0`
                )
                .join(' UNION '),
            [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
        ),
        removeRow: (tableName: string, id: number) => execute([tableName], `DELETE FROM "${tableName}" WHERE id = ?`, [id]),
        setLabel: (referencingTable: string, column: string, id: number, labelId: number) =>
            execute([referencingTable], `UPDATE OR IGNORE "${referencingTable}" SET ${column} = ? WHERE id = ?`, [labelId, id]),
        findIdByIdentity: (tableName: string, zone: string, syncId: string) =>
            select<{ readonly id: number }>(`SELECT id FROM "${tableName}" WHERE sync_zone = ? AND sync_id = ? LIMIT 1`, [
                zone,
                syncId
            ]).pipe(Effect.map(rows => rows.at(0)?.id ?? null)),
        findIdByTitle: (tableName: string, zone: string, title: string) =>
            select<{ readonly id: number }>(
                `SELECT id FROM "${tableName}" WHERE sync_zone = ? AND title = ? AND deleted_at IS NULL${tableName === 'categories' ? ' AND is_default = 0' : ''} ORDER BY id LIMIT 1`,
                [zone, title]
            ).pipe(Effect.map(rows => rows.at(0)?.id ?? null)),
        setCategoryParent: (categoryId: number, parentId: number | null) =>
            execute(['categories'], `UPDATE categories SET parent_id = ? WHERE id = ?`, [parentId, categoryId]),
        copyCategoryTranslations: (fromCategoryId: number, toCategoryId: number) =>
            execute(
                ['default_category_translations'],
                `INSERT OR IGNORE INTO default_category_translations (category_id, language, title)
                    SELECT ?, language, title FROM default_category_translations WHERE category_id = ?`,
                [toCategoryId, fromCategoryId]
            )
    };
};
