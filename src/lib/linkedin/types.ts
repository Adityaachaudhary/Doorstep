/**
 * Fetching a user's own LinkedIn profile from the URL they entered. GATED (docs/rules.md section 17):
 * the default implementation is `disabled`; enable another only with an approval in docs/Memory.md.
 */
export interface LinkedInProfileProvider {
  id: string;
  fetchProfile(url: string): Promise<{ text: string; structured?: unknown; source: string }>;
}
