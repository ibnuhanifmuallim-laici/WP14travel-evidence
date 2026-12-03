import { getStore } from "@netlify/blobs";

// Site-wide store is pinned explicitly to Singapore. Every function must use
// this helper so reads/writes/deletes address the same regional store.
export const STORE_NAME = "wp14-travel-evidence";
export const STORE_REGION = "ap-southeast-1";
export const store = () => getStore({ name: STORE_NAME, region: STORE_REGION });
export const sessionKey = (sid) => `session:${sid}`;
export const assetKey = (sid, assetId) => `asset:${sid}:${assetId}`;
