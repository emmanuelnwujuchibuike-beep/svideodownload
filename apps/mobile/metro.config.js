// Metro for the Frenz app inside the FrenzSave repo.
//
// The app imports two dependency-free folders from the website's code instead of
// copying them, so there is one contract and one palette (docs/API.md →
// "Shipping the SDK to native/desktop"):
//   @frenzsave/sdk           → ../../lib/sdk
//   @frenzsave/design-tokens → ../../lib/platform/design-tokens.ts
// The aliases live in tsconfig.json (Metro reads tsconfig paths). Metro only
// bundles files it watches, so it watches those two folders, not the whole repo.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const repoRoot = path.resolve(__dirname, "../..");
const config = getDefaultConfig(__dirname);

config.watchFolders = [path.join(repoRoot, "lib/sdk"), path.join(repoRoot, "lib/platform")];

module.exports = config;
