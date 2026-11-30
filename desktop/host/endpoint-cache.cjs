// What each OpenAI-compatible endpoint offers for provider-side prompt caching, in one place: the
// tool loop asks this module, never the endpoint's name. Every endpoint is its own capability;
// the profiles below hold only what the providers' documentation states (read 2026-11-29), and
// whether an endpoint really reports cache counters is learned from its responses (cache-metrics).
//
// OpenAI (developers.openai.com/api/docs/guides/prompt-caching): caching is on by default; the
//   whole rendered prefix (tools, instructions, conversation) must match; 1,024 visible input
//   tokens is the documented minimum for GPT-5.6 and later (earlier models: "varies by request
//   settings", no figure given); cache reads bill at 0.1x input (0.05x on a few named models);
//   prompt_cache_key influences routing and does not guarantee a hit.
// Anthropic's OpenAI-compatible layer (platform.claude.com/docs/en/api/openai-sdk): "Prompt
//   caching is not supported" there, cache_control is not part of it and prompt_tokens_details is
//   always empty. Caching needs the native Messages API, which this route does not speak.
// Any other server: nothing is assumed; its counters, if any, are read from its responses.

const PROFILES = [
  {
    id: 'openai', label: 'OpenAI', hosts: ['api.openai.com'],
    caching: 'automatic',
    // The documented minimum for current models; used to decide which requests are worth
    // measuring (a shorter prompt is simply processed without caching).
    minPrefixTokens: 1024,
    // Billed rate of a cached input token, as a share of an uncached one.
    cachedRate: 0.1,
    // A per-assignment routing key; off unless the caller asks for it (provider defaults first).
    cacheKeyField: 'prompt_cache_key',
  },
  {
    id: 'anthropic-compat', label: 'Anthropic (OpenAI-compatible layer)', hosts: ['api.anthropic.com'],
    caching: 'unsupported',
    minPrefixTokens: null, cachedRate: null, cacheKeyField: null,
  },
];
const UNKNOWN = { id: 'other', label: 'Other OpenAI-compatible server', hosts: [], caching: 'unknown',
  minPrefixTokens: null, cachedRate: null, cacheKeyField: null };

function profileFor(baseUrl) {
  let host = '';
  try { host = new URL(baseUrl).host.toLowerCase(); } catch {}
  return PROFILES.find((profile) => profile.hosts.includes(host)) ?? UNKNOWN;
}

const count = (v) => Number.isFinite(v) && v >= 0 ? v : null;
// Token counts from a chat-completions usage object, in whichever of the shapes compatible servers
// use. cachedInputTokens and cacheWriteTokens are null when the response does not report them,
// which is not the same as 0: a server that reports nothing says nothing about hits.
function readUsage(usage) {
  const u = usage && typeof usage === 'object' ? usage : {};
  const details = u.prompt_tokens_details ?? u.input_tokens_details ?? {};
  let cached = count(details.cached_tokens);
  let writes = count(details.cache_write_tokens) ?? count(details.cache_creation_tokens);
  let input = count(u.prompt_tokens) ?? count(u.input_tokens);
  // The Messages-style counters some servers pass through, where input excludes cache reads/writes.
  const read = count(u.cache_read_input_tokens), created = count(u.cache_creation_input_tokens);
  if (read !== null || created !== null) {
    if (cached === null) cached = read ?? 0;
    if (writes === null) writes = created ?? 0;
    if (count(u.prompt_tokens) === null && input !== null) input += (read ?? 0) + (created ?? 0);
  }
  return {
    inputTokens: input, cachedInputTokens: cached, cacheWriteTokens: writes,
    outputTokens: count(u.completion_tokens) ?? count(u.output_tokens),
    countersMissing: cached === null,
  };
}

// The input's cost in uncached-token equivalents: an uncached token is 1, a cached one the
// profile's documented rate. Prices per model change and are not kept here; the measurement
// script converts to money with a price the user gives it. null when the rate is unknown.
function inputCost(profile, { inputTokens, cachedInputTokens }) {
  if (inputTokens === null) return null;
  if (!cachedInputTokens) return inputTokens;
  if (profile.cachedRate === null) return null;
  return inputTokens - cachedInputTokens + cachedInputTokens * profile.cachedRate;
}

module.exports = { profileFor, readUsage, inputCost, PROFILES };
