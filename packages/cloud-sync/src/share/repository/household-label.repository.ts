import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SYNC_DELETED_RECORD_TYPE } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { SYNC_TOKEN_PLACEHOLDER_PREFIX } from '../../apply/constant/sync-insert-placeholders.constant';
import { HOUSEHOLD_LABEL_REFERENCES } from '../constant/household-label-references.constant';

import type { HouseholdLabeledRowInterface } from '../interface/household-labeled-row.interface';
import type { HouseholdRowIdentityInterface } from '../interface/household-row-identity.interface';

const LABEL_OWNERS: Readonly<Record<string, readonly [string, string, string]>> = {
    budgets: ['budgets', 'id', 'budgets'],
    budget_category_limits: ['budgets', 'budget_id', 'budget_category_limits'],
    budget_sinking_funds: ['budgets', 'budget_id', 'budget_sinking_funds'],
    budget_limit_changes: ['budgets', 'budget_id', 'budget_category_limits'],
    rule_actions: ['rules', 'rule_id', 'rule_actions']
};

const INTEGRATION_ACCOUNTS = `FROM accounts a INNER JOIN bank_integrations named ON named.id = a.integration_id
    WHERE named.sync_id = i.sync_id AND a.sync_zone = ?1`;
const INTEGRATION_COPIES =
    'SELECT id FROM bank_integrations WHERE sync_id = (SELECT sync_id FROM bank_integrations WHERE id = ?1) AND id <> ?1';

const isSameOwnTitle = (label: string, shared: string) =>
    `${shared}.title = ${label}.title AND ${label}.is_default = 0 AND ${shared}.is_default = 0`;
const hasSameParent = (label: string, shared: string) =>
    `(${shared}.parent_id IS ${label}.parent_id OR EXISTS (SELECT 1 FROM categories parent INNER JOIN categories shared_parent
        ON shared_parent.sync_id = parent.sync_id OR (${isSameOwnTitle('parent', 'shared_parent')})
        WHERE parent.id = ${label}.parent_id AND shared_parent.id = ${shared}.parent_id))`;
const isSameLabel = (label: string, shared: string, tableName: string) =>
    tableName === 'categories'
        ? `(${shared}.sync_id = ${label}.sync_id OR (${isSameOwnTitle(label, shared)} AND ${shared}.deleted_at IS NULL
            AND ${hasSameParent(label, shared)}))`
        : `(${shared}.title = ${label}.title AND ${shared}.deleted_at IS NULL)`;
const joinUnsent = (owner: string, changed: string) =>
    `INNER JOIN sync_outbox unsent ON unsent.sync_zone = ${owner}.sync_zone AND unsent.sync_id = ${owner}.sync_id
        AND unsent.operation = 'SAVE' AND instr(unsent.changed_columns, '"${changed}"') > 0
    LEFT JOIN sync_record synced ON synced.sync_zone = ${owner}.sync_zone AND synced.sync_id = ${owner}.sync_id
        AND synced.record_type <> '${SYNC_DELETED_RECORD_TYPE}'`;
const isSynced = (label: string) => `COALESCE(instr(synced.payload, ${label}.sync_id) > 0, synced.sync_id IS NOT NULL)`;
const IS_SERIES_CATEGORY_SHARED = `(c.id IS NULL OR (c.id = f.category_id AND NOT ${isSynced('c')})
    OR EXISTS (SELECT 1 FROM categories known WHERE known.sync_zone = ?1 AND ${isSameLabel('c', 'known', 'categories')}))`;
const IS_SERIES_MERGED = `EXISTS (SELECT 1 FROM recurring_series merged WHERE merged.sync_zone = s.sync_zone AND merged.kind = s.kind
    AND merged.merchant_key = s.merchant_key AND merged.period_days = s.period_days AND ${isSynced('merged')})`;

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
                `SELECT id, sync_id AS syncId, sync_zone AS syncZone, ${tableName === 'categories' ? 'parent_id' : 'NULL'} AS parentId, ${tableName === 'categories' ? 'is_default' : '0'} AS isDefault
                    FROM "${tableName}" WHERE id = ?`,
                [id]
            ).pipe(Effect.map(rows => rows.at(0) ?? null)),
        findLabeledIdsInZone: (tableName: string, zone: string) =>
            select<{ readonly id: number }>(`SELECT id FROM "${tableName}" WHERE sync_zone = ? ORDER BY id`, [zone]).pipe(
                Effect.map(rows => rows.map(({ id }) => id))
            ),
        findSharedLabels: (tableName: string) =>
            select<{ readonly id: number; readonly ownId: number | null; readonly isSameRow: number }>(
                `SELECT shared.id AS id, own.id AS ownId, own.sync_id = shared.sync_id AS isSameRow FROM "${tableName}" shared
                    LEFT JOIN "${tableName}" own ON own.id = (SELECT named.id FROM "${tableName}" named WHERE named.sync_zone = ?2
                        AND (named.sync_id = shared.sync_id OR ${isSameLabel('named', 'shared', tableName)})
                        ORDER BY named.sync_id = shared.sync_id DESC, named.id LIMIT 1)
                    WHERE shared.sync_zone = ?1 ORDER BY shared.id`,
                [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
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

                    return select<{ readonly id: number; readonly labelId: number; readonly isUsed: number }>(
                        `SELECT r.id AS id, r.${column} AS labelId,
                                EXISTS (SELECT 1 FROM "${usingTable}" used INNER JOIN "${tableName}" named ON named.id = used.${column}
                                    WHERE used.${ownerColumn} = o.id AND used.deleted_at IS NULL AND (named.id = l.id
                                        OR (named.sync_zone = ?1 AND ${isSameLabel('l', 'named', tableName)}))) AS isUsed
                            FROM "${referencingTable}" r INNER JOIN "${tableName}" l ON l.id = r.${column}
                            INNER JOIN "${ownerTable}" o ON o.id = r.${ownerColumn}
                            ${joinUnsent('o', ownerColumn === 'id' ? column : referencingTable)}
                            WHERE o.sync_zone = ?1 AND l.sync_zone = ?2 AND o.deleted_at IS NULL AND (NOT ${isSynced('l')}
                                OR (isUsed AND EXISTS (SELECT 1 FROM "${tableName}" copy WHERE copy.sync_zone = ?1 AND copy.sync_id = l.sync_id)))`,
                        [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
                    ).pipe(Effect.map(rows => rows.map(row => ({ ...row, referencingTable, column }))));
                }
            ).pipe(Effect.map(parts => parts.flat())),
        findNewPersonalSeries: select<{ readonly seriesId: number; readonly removedFundId: number | null }>(
            `SELECT DISTINCT s.id AS seriesId, CASE WHEN f.deleted_at IS NOT NULL THEN f.id END AS removedFundId
                FROM budgets b INNER JOIN budget_sinking_funds f ON f.budget_id = b.id
                INNER JOIN recurring_series s ON s.id = f.recurring_series_id
                ${joinUnsent('b', 'budget_sinking_funds')}
                LEFT JOIN categories c ON c.id = s.category_id
                WHERE NOT ${isSynced('s')} AND b.sync_zone = ?1 AND s.sync_zone = ?2 AND b.deleted_at IS NULL
                    AND (f.deleted_at IS NOT NULL OR (${IS_SERIES_CATEGORY_SHARED} AND NOT ${IS_SERIES_MERGED}))`,
            [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
        ),
        findMisalignedIntegrations: select<Pick<HouseholdRowIdentityInterface, 'id' | 'syncZone'>>(
            `SELECT i.id, i.sync_zone AS syncZone FROM bank_integrations i
                WHERE i.deleted_at IS NULL AND i.token NOT LIKE '${SYNC_TOKEN_PLACEHOLDER_PREFIX}%' AND CASE i.sync_zone
                    WHEN ?1 THEN NOT EXISTS (SELECT 1 ${INTEGRATION_ACCOUNTS})
                    ELSE EXISTS (SELECT 1 ${INTEGRATION_ACCOUNTS} AND a.deleted_at IS NULL) END`,
            [HOUSEHOLD_SYNC_ZONE]
        ),
        replaceIntegrationCopy: (id: number) =>
            Effect.andThen(
                execute(['accounts'], `UPDATE accounts SET integration_id = ?1 WHERE integration_id IN (${INTEGRATION_COPIES})`, [id]),
                execute(['bank_integrations'], `DELETE FROM bank_integrations WHERE id IN (${INTEGRATION_COPIES})`, [id])
            ),
        removeRow: (tableName: string, id: number) => execute([tableName], `DELETE FROM "${tableName}" WHERE id = ?`, [id]),
        setLabel: (referencingTable: string, column: string, id: number, labelId: number) =>
            Effect.andThen(
                execute([referencingTable], `UPDATE OR IGNORE "${referencingTable}" SET ${column} = ? WHERE id = ?`, [labelId, id]),
                referencingTable === 'budget_category_limits'
                    ? execute([referencingTable], `DELETE FROM budget_category_limits WHERE id = ? AND category_id <> ?`, [id, labelId])
                    : Effect.succeed([])
            ),
        findIdByIdentity: (tableName: string, zone: string, syncId: string) =>
            select<{ readonly id: number }>(`SELECT id FROM "${tableName}" WHERE sync_zone = ? AND sync_id = ? LIMIT 1`, [
                zone,
                syncId
            ]).pipe(Effect.map(rows => rows.at(0)?.id ?? null)),
        findSameLabelId: (tableName: string, zone: string, id: number) =>
            select<{ readonly id: number }>(
                `SELECT named.id AS id FROM "${tableName}" l INNER JOIN "${tableName}" named ON named.sync_zone = ?1 AND ${isSameLabel('l', 'named', tableName)}
                    WHERE l.id = ?2 ORDER BY named.sync_id = l.sync_id DESC, named.id LIMIT 1`,
                [zone, id]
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
