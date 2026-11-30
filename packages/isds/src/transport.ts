export type IsdsRequest = {
  readonly url: string;
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
};

export type IsdsResponse = { readonly status: number; readonly body: string };

export type IsdsTransport = (request: IsdsRequest) => Promise<IsdsResponse>;

export const DEFAULT_TIMEOUT_MS = 30_000;

export const fetchTransport: IsdsTransport = async (request) => {
  const response = await fetch(request.url, {
    method: "POST",
    headers: request.headers,
    body: request.body,
    signal: request.signal,
    redirect: "error",
  });
  return { status: response.status, body: await response.text() };
};
