import brandConfig from '../brand.json';

/**
 * Single source of truth for the app's name and every name-derived identifier.
 *
 * To rebrand the whole app: edit brand.json, then run `npm run brand:sync`
 * (updates package.json). Everything else reads from BRAND at build/run time.
 * Do not hardcode the app name anywhere else.
 *
 * Use case -> variable:
 *   Human-facing text (titles, dialogs, prompts, alt text) ... displayName
 *   Two-tone logotype on the welcome screen / splash ......... wordmark [lead, accent]
 *   Machine-facing id (MCP server name, config keys, files) ... slug
 *   npm package name + executable ............................. packageName  (slug + channel)
 *   macOS bundle id ........................................... bundleId
 *   Project identity file / per-project config folder ......... projectFile / projectDir
 *   Local MCP HTTP server starting port ....................... mcpDefaultPort
 *   GitHub release publisher target ........................... repo
 */
export const BRAND = {
  displayName: brandConfig.displayName,
  wordmark: [brandConfig.wordmark[0], brandConfig.wordmark[1]] as const,
  slug: brandConfig.slug,
  channel: brandConfig.channel,
  bundleId: brandConfig.bundleId,
  projectFile: brandConfig.projectFile,
  projectDir: brandConfig.projectDir,
  mcpDefaultPort: brandConfig.mcpDefaultPort,
  repo: brandConfig.repo,

  // Derived from slug / channel (the minimum set of variations).
  packageName: `${brandConfig.slug}-${brandConfig.channel}`,
  settingsFile: `${brandConfig.slug}-settings.json`,
  secretsFile: `${brandConfig.slug}-secrets.enc`,
  themeStorageKey: `${brandConfig.slug}-theme`,
} as const;
