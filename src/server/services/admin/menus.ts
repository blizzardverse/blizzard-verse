import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { MENU_KEYS } from "./constants";
import type { MenuAdminDTO, MenuKey } from "./dto";
import { assertCan, auditAdmin, type AdminActor } from "./context";
import { menuInputSchema, menuKeySchema } from "./schemas";

export async function listMenusAdmin(ctx: AdminActor): Promise<MenuAdminDTO[]> {
  assertCan(ctx, "content.write");
  const docs = await (await cols.menus()).find({}, { maxTimeMS: queryTimeout() }).limit(10).toArray();
  const byKey = new Map(docs.map((d) => [d.key, d]));
  return MENU_KEYS.map((key) => {
    const d = byKey.get(key);
    return { key, items: d?.items.map((i) => ({ label: i.label, href: i.href })) ?? [], updatedAt: d?.updatedAt.toISOString() ?? null };
  });
}

export async function saveMenu(ctx: AdminActor, rawKey: string, raw: unknown): Promise<MenuAdminDTO> {
  assertCan(ctx, "content.write");
  const key: MenuKey = menuKeySchema.parse(rawKey);
  const { items } = menuInputSchema.parse(raw);
  const now = new Date();
  const c = await cols.menus();
  const before = await c.findOne({ key }, { projection: { items: 1 }, maxTimeMS: queryTimeout() });
  await c.updateOne(
    { key },
    {
      $set: { items, updatedAt: now, updatedBy: ctx.user._id },
      $setOnInsert: { _id: new ObjectId(), key, createdAt: now, createdBy: ctx.user._id },
    },
    { upsert: true },
  );
  await auditAdmin(ctx, "menu.update", { type: "menu", id: key }, { items: items.length, before: before?.items.length ?? 0 });
  return { key, items, updatedAt: now.toISOString() };
}
