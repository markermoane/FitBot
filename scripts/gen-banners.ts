import { renderMainBannerPng, renderMenuBannerPng } from "../src/cards.js";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
const base = resolve(import.meta.dirname, "..");
writeFileSync(resolve(base, "public/banners/main.png"), await renderMainBannerPng());
writeFileSync(resolve(base, "public/banners/menu.png"), await renderMenuBannerPng());
console.log("ok");
