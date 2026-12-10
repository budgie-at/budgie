import { eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { Db } from '../../@generic/service/db.service';
import { UiThemeEntityTable } from '../table/ui-theme-entity.table';

import type { UiThemeCreateEntityInterface } from '../entity/ui-theme-create-entity.interface';
import type { UiThemeUpdateEntityInterface } from '../entity/ui-theme-update-entity.interface';

export class UiThemeRepository extends Context.Service<UiThemeRepository>()('@budgie/contracts/UiThemeRepository', {
    make: Effect.succeed({
        findAll: Db.query(db => db.query.UiThemeEntityTable.findMany({ orderBy: { id: 'asc' } })),
        findById: (id: number) =>
            Db.query(db => db.query.UiThemeEntityTable.findFirst({ where: { id } })).pipe(Effect.map(theme => theme ?? null)),
        create: (input: UiThemeCreateEntityInterface) =>
            Db.query(db => db.insert(UiThemeEntityTable).values([input]).returning()).pipe(Effect.map(([theme]) => theme)),
        update: (id: number, input: UiThemeUpdateEntityInterface) =>
            Db.query(db =>
                db
                    .update(UiThemeEntityTable)
                    .set({ ...input, updatedAt: new Date() })
                    .where(eq(UiThemeEntityTable.id, id))
                    .returning()
            ).pipe(Effect.map(([theme]) => theme)),
        delete: (id: number) => Db.query(db => db.delete(UiThemeEntityTable).where(eq(UiThemeEntityTable.id, id))).pipe(Effect.asVoid)
    })
}) {
    static readonly layer = Layer.effect(UiThemeRepository, UiThemeRepository.make);
}
