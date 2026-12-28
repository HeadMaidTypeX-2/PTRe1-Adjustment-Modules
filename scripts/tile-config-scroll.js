/**
 * Tile Config — scroll bar for DGA's Puzzle tab
 * ---------------------------------------------
 * Foundry clips a window's body (`.window-content { overflow: hidden }`) and leaves scrolling to
 * each tab, through the `scrollable` class. DGA's Puzzle tab (templates/tile-settings.hbs, 1.0.9)
 * doesn't have it. When its contents are taller than the screen, as on a Reinforcements Platform,
 * nothing scrolls: Update Tile is cut off, and focusing a low field shifts the whole body up,
 * taking the tab bar out of view with no way back.
 *
 * This makes the tab scroll and keeps the tab bar and footer in place. The Dialogue section, which
 * sits between the tabs and the footer, scrolls on its own when open on a short screen.
 * Remove once DGA's tab scrolls by itself.
 */

import { featureEnabled } from "./feature-toggles.js";

const BODY = "ptre1-tile-body";

const STYLE = `
  .${BODY} { min-height: 0; display: flex; flex-direction: column; flex-wrap: nowrap; }
  .${BODY} > * { flex-shrink: 0; }
  .${BODY} > .tab[data-tab="puzzle"].active {
    flex: 0 1 auto; min-height: 8rem; overflow: hidden auto; padding-right: 0.5rem;
  }
  .${BODY} > .tab[data-tab="puzzle"] > * { flex-shrink: 0; }
  .${BODY} > .tab.scrollable { flex-shrink: 1; min-height: 0; }
  .${BODY} > details.ptre1-dialogue[open] { flex-shrink: 1; min-height: 8rem; overflow: hidden auto; }
`;

Hooks.once("init", () => {
  const style = document.createElement("style");
  style.id = "ptre1-tile-config-scroll";
  style.textContent = STYLE;
  document.head.append(style);
});

Hooks.on("renderTileConfig", (app, html) => {
  const root = typeof html?.querySelector === "function" ? html : html?.[0];
  const body = root?.querySelector('.tab[data-tab="puzzle"]')?.parentElement;
  if (!body) return;
  body.classList.toggle(BODY, featureEnabled("tileConfigScroll"));
  body.scrollTop = 0;
});
