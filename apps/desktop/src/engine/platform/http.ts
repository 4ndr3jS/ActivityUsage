import { ProviderError } from "../provider";

const MAXIMUM_RESPONSE_BYTES = 1_048_576;

export type FetchImplementation = typeof fetch;

export async function fetchProviderJson(
  providerName: string,
  url: string,
  init: RequestInit,
  fetchImplementation: FetchImplementation = fetch
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImplementation(url, { ...init, cache: "no-store" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ProviderError("timeout", `${providerName} usage request timed out.`, true);
    }
    throw new ProviderError("network_error", `${providerName} usage request failed.`, true);
  }
  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(
      "auth_required",
      `${providerName} rejected the local OAuth credential. Sign in with the provider CLI again.`
    );
  }
  if (!response.ok) {
    throw new ProviderError(
      "provider_error",
      `${providerName} usage request failed with HTTP ${response.status}.`,
      response.status >= 500
    );
  }
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAXIMUM_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw invalidResponse(providerName);
  }
  const text = await readLimitedText(response, MAXIMUM_RESPONSE_BYTES, providerName);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw invalidResponse(providerName);
  }
}

/** Read a response body with a hard byte cap so chunked responses cannot allocate unbounded memory. */
export async function readLimitedText(response: Response, limit: number, providerName: string): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw invalidResponse(providerName);
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw invalidResponse(providerName);
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function invalidResponse(providerName: string): ProviderError {
  return new ProviderError("invalid_response", `${providerName} returned an invalid usage response.`);
}
