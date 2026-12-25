import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { HOUSEHOLD_LABEL_REFERENCES } from '../constant/household-label-references.constant';

import type { HouseholdLabeledRowInterface } from '../interface/household-labeled-row.interface';

const BUDGET_ZONE_SQL = '(SELECT sync_zone FROM budgets WHERE id = r.budget_id)';
const OWNER_ZONE_SQL: Readonly<Record<string, string>> = {
    budgets: 'r.sync_zone',
    budget_category_limits: BUDGET_ZONE_SQL,
    budget_sinking_funds: BUDGET_ZONE_SQL,
    budget_limit_changes: BUDGET_ZONE_SQL,
    rule_actions: '(SELECT sync_zone FROM rules WHERE id = r.rule_id)',
    recurring_series: 'r.sync_zone'
};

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
        findPersonalLabelsInHousehold: (tableName: string) =>
            Effect.forEach(
                (HOUSEHOLD_LABEL_REFERENCES[tableName] ?? []).filter(([referencingTable]) => referencingTable in OWNER_ZONE_SQL),
                ([referencingTable, column]) =>
                    select<{ readonly id: number; readonly labelId: number }>(
                        `SELECT r.id AS id, r.${column} AS labelId FROM "${referencingTable}" r INNER JOIN "${tableName}" l ON l.id = r.${column}
                            WHERE ${OWNER_ZONE_SQL[referencingTable]} = ? AND l.sync_zone = ?`,
                        [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
                    ).pipe(Effect.map(rows => rows.map(row => ({ ...row, referencingTable, column }))))
            ).pipe(Effect.map(parts => parts.flat())),
        findPersonalSeriesInHousehold: select<{ readonly id: number }>(
            `SELECT DISTINCT s.id AS id FROM budgets b INNER JOIN budget_sinking_funds f ON f.budget_id = b.id
                INNER JOIN recurring_series s ON s.id = f.recurring_series_id
                INNER JOIN sync_outbox o ON o.sync_zone = b.sync_zone AND o.sync_id = b.sync_id AND o.operation = 'SAVE'
                    AND instr(o.changed_columns, 'budget_sinking_funds') > 0
                WHERE b.sync_zone = ? AND s.sync_zone = ?`,
            [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
        ).pipe(Effect.map(rows => rows.map(({ id }) => id))),
        setLabel: (referencingTable: string, column: string, id: number, labelId: number) =>
            execute([referencingTable], `UPDATE OR REPLACE "${referencingTable}" SET ${column} = ? WHERE id = ?`, [labelId, id]),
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
