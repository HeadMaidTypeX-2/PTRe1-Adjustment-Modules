/**
 * Interacting with solid tiles (DGA 1.0.10).
 *
 * DGA 1.0.10 skips a tile's interactions when a wall lies between the token and the tile's
 * centre. But a tile flagged "solid" gets wall edges around itself, so it always blocks its own
 * interaction: boulders, breakable rocks, cuttable trees and signs all stop answering.
 *
 * DGA lets an interaction opt out with `allowThroughWall`. This turns that on for every
 * interaction and repeats the wall check here, ignoring the tile's own edges, so real walls
 * still block. Interactions that already allow it are left alone. A no-op before DGA 1.0.10.
 */
import { featureEnabled } from "./feature-toggles.js";
import { DGA, POKEMON_ASSETS, afterModuleInit } from "./dylan-modules.js";

const MODULE_ID = "PTRe1-Adjustment-Modules";
const FEATURE = "tileInteractFix";
const WRAPPED = Symbol("ptre1TileInteract");

/** Is there a wall between the token and the tile's centre, other than the tile's own edges? */
export function blockedByOtherWall(tileDoc, tokenDoc) {
  const tile = tileDoc?.object;
  const token = tokenDoc?.object;
  if (!tile || !token) return false;
  const hits = token.checkCollision(canvas.grid.getCenterPoint(tile.center), { mode: "all" }) || [];
  return hits.some((hit) => [...(hit.edges ?? [])].some((edge) => edge.object !== tile));
}

function wrapInteractions() {
  const module = game.modules.get(DGA);
  if (!foundry.utils.isNewerVersion(module?.version ?? "0", "1.0.9")) return;
  const interactions = module.api?.tileInteractions;
  for (const [key, entry] of Object.entries(interactions ?? {})) {
    if (!entry?.callback || entry.allowThroughWall || entry[WRAPPED]) continue;
    interactions[key] = {
      ...entry,
      [WRAPPED]: true,
      get allowThroughWall() {
        return featureEnabled(FEATURE);
      },
      async callback(tileDoc, tokenDoc) {
        if (featureEnabled(FEATURE)) {
          try {
            if (blockedByOtherWall(tileDoc, tokenDoc)) return false;
          } catch (err) {
            console.error(`${MODULE_ID} | Tile interaction: wall check failed; allowing it.`, err);
          }
        }
        return entry.callback(tileDoc, tokenDoc);
      },
    };
  }
}

// Pokémon Assets adds its own interactions (Strength, Cut, Rock Smash…) after DGA's.
Hooks.once("init", () => {
  afterModuleInit(DGA, wrapInteractions);
  afterModuleInit(POKEMON_ASSETS, wrapInteractions);
});
