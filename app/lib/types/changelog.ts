/**
 * The players' changelog (`changelog.json` at the project root), written by `scripts/changelog.js`
 * and imported into the bundle: it can never announce a version that is not deployed.
 */
export type ChangelogKind = 'feature' | 'improvement' | 'fix'

export interface ChangelogEntry {
  kind: ChangelogKind;
  /** A lowercase slug naming the part of the product touched (`profil`, `match`), or `null`. */
  scope: string | null;
  /** French Markdown, written for a player. */
  text: string;
}

export interface ChangelogRelease {
  /** Semantic version, without a leading "v". */
  version: string;
  /** ISO 8601, UTC. */
  date: string;
  title: string | null;
  /** Features, then improvements, then fixes. Empty for a release players will not notice. */
  entries: ChangelogEntry[];
}
