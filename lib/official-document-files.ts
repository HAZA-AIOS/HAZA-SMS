import type {D1Database} from "@cloudflare/workers-types";
import {officialAssetTypes} from "./institution-profile";

export type OfficialFile = {id:string; asset_type:string; campus_id:string|null; original_name:string};

// Document renderers use the school-only default. Configuration also lists existing campus overrides.
export async function currentOfficialFiles(db:D1Database, organizationId:string, includeCampusOverrides=false) {
  const {results} = await db.prepare(`
    SELECT id, asset_type, campus_id, original_name FROM (
      SELECT id, asset_type, campus_id, original_name,
        row_number() OVER (PARTITION BY campus_id, asset_type ORDER BY created_at DESC, rowid DESC) AS recent
      FROM storage_assets WHERE organization_id=?1 AND (?2=1 OR campus_id IS NULL)
        AND asset_type IN (SELECT value FROM json_each(?3))
    ) WHERE recent=1
  `).bind(organizationId, Number(includeCampusOverrides), JSON.stringify(officialAssetTypes)).all<OfficialFile>();
  return results;
}
