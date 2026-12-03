import { store, sessionKey, assetKey } from "./lib/store.mjs";

export default async () => {
  const db = store();
  const now = Date.now();
  const { blobs = [] } = await db.list({ prefix:"session:" });
  let sessionsDeleted = 0;
  let assetsDeleted = 0;
  // Keep each run bounded; the next scheduled run continues the cleanup.
  for (const item of blobs.slice(0, 250)) {
    const sid = item.key.slice("session:".length);
    const session = await db.get(sessionKey(sid), { type:"json" });
    if (!session || Number(session.expiresAt) <= now || session.status === "closed") {
      const { blobs: assets = [] } = await db.list({ prefix:`asset:${sid}:` });
      for (const asset of assets) { await db.delete(asset.key); assetsDeleted++; }
      await db.delete(sessionKey(sid));
      sessionsDeleted++;
    }
  }
  console.log(JSON.stringify({ sessionsDeleted, assetsDeleted }));
};
export const config = { schedule: "*/15 * * * *" };
