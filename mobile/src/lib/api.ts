import { apiErrorSchema, sessionTokensSchema, type ApiErrorBody } from '@wellness/contracts';
import type { z } from 'zod';
import { useSessionStore } from '@/store/session';
import { API_BASE_URL } from './config';
import { getDeviceId } from './device';
import { askToConfirm, currentPass } from './stepUp';

const TIMEOUT_MS = 15_000;
/** For files, on a slow connection. */
export const UPLOAD_TIMEOUT_MS = 90_000;

export class ApiError extends Error {
  constructor(
    message: string,
    /** Not set when the server could not be reached. */
    readonly status?: number,
    readonly body?: ApiErrorBody,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get code(): string | undefined {
    return this.body?.code;
  }
}

/** The server's error code, such as `OTP_EXPIRED`, if it gave one. */
export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.code : undefined;
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Sent instead of `body`, for requests with files. */
  form?: FormData;
  /** The person the request is about. Needed by every endpoint about one person's data. */
  profileId?: string;
  timeoutMs?: number;
};

// Messages name the path only: they may reach crash reports, so they never repeat any data.
async function send(path: string, options: Options, accessToken?: string): Promise<Response> {
  const { method = 'GET', body, form, profileId, timeoutMs = TIMEOUT_MS } = options;
  const pass = accessToken && currentPass();
  const deviceId = await getDeviceId();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        // Limits how many codes one phone can ask for.
        'X-Device-Id': deviceId,
        ...(profileId ? { 'X-Profile-Id': profileId } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(pass ? { 'X-Step-Up': pass } : {}),
      },
      // With a form, the phone sets the content type itself: it holds the border between the parts.
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(`Could not reach ${path}`);
  } finally {
    clearTimeout(timer);
  }
}

async function checkStatus(path: string, response: Response): Promise<void> {
  if (response.ok) return;
  const body = apiErrorSchema.safeParse(await response.json().catch(() => null));
  throw new ApiError(`Request to ${path} failed`, response.status, body.data);
}

async function read<Schema extends z.ZodType>(
  path: string,
  response: Response,
  schema: Schema,
): Promise<z.infer<Schema>> {
  await checkStatus(path, response);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new ApiError(`Unexpected response from ${path}`, response.status);
  }
  return parsed.data;
}

/** Calls an endpoint that needs no sign-in and checks the answer against a shared contract. */
export async function publicRequest<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  options: Options = {},
): Promise<z.infer<Schema>> {
  return read(path, await send(path, options), schema);
}

let refreshing: Promise<string> | null = null;

/**
 * Exchanges the refresh token. It works only once, and using it twice signs the patient out
 * everywhere, so calls that find their access token expired at the same time share one exchange.
 */
function refreshAccessToken(): Promise<string> {
  refreshing ??= exchangeRefreshToken().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function exchangeRefreshToken(): Promise<string> {
  const path = '/v1/auth/refresh';
  const before = useSessionStore.getState().session;
  if (!before) throw new ApiError('Not signed in', 401);
  const isSameSession = () =>
    useSessionStore.getState().session?.refreshToken === before.refreshToken;
  try {
    const tokens = await publicRequest(path, sessionTokensSchema, {
      method: 'POST',
      body: { refreshToken: before.refreshToken },
    });
    // The patient may have signed out while this was on its way.
    if (!isSameSession()) throw new ApiError('Not signed in', 401);
    await useSessionStore.getState().replaceTokens(tokens);
    return tokens.accessToken;
  } catch (error) {
    // Only the server can end a session. A lost connection must not sign anyone out.
    if (error instanceof ApiError && error.status === 401 && isSameSession()) {
      await useSessionStore.getState().end('expired');
    }
    throw error;
  }
}

async function sendSignedIn(path: string, options: Options): Promise<Response> {
  const used = useSessionStore.getState().session;
  if (!used) throw new ApiError('Not signed in', 401);
  const response = await send(path, options, used.accessToken);
  if (response.status !== 401) return response;
  const current = useSessionStore.getState().session;
  // Never repeat a request for someone who signed in on this phone in the meantime.
  if (current?.accountId !== used.accountId) throw new ApiError('Not signed in', 401);
  const isRefreshed = current.accessToken !== used.accessToken;
  return send(path, options, isRefreshed ? current.accessToken : await refreshAccessToken());
}

/** A family member's access can end at any moment. The app must then stop showing that person. */
async function noteLostProfile<T>({ profileId }: Options, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (profileId && errorCode(error) === 'PROFILE_NOT_LINKED') {
      useSessionStore.getState().loseProfile(profileId);
    }
    throw error;
  }
}

/** Sensitive actions need the PIN or the fingerprint. The server says so, and then it is tried again. */
async function confirmed<T>(options: Options, request: () => Promise<T>): Promise<T> {
  try {
    return await noteLostProfile(options, request);
  } catch (error) {
    if (errorCode(error) !== 'STEP_UP_REQUIRED' || !(await askToConfirm())) throw error;
    return noteLostProfile(options, request);
  }
}

/** Calls an endpoint as the signed-in patient, renewing the access token when it has expired. */
export async function apiRequest<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  options: Options = {},
): Promise<z.infer<Schema>> {
  return confirmed(options, async () => read(path, await sendSignedIn(path, options), schema));
}

/** The same, for a file. */
export async function apiDownload(path: string, options: Options = {}): Promise<Uint8Array> {
  return confirmed(options, async () => {
    const response = await sendSignedIn(path, options);
    await checkStatus(path, response);
    return new Uint8Array(await response.arrayBuffer());
  });
}

/** The same, for endpoints that answer with no content. */
export async function apiCommand(path: string, options: Options = {}): Promise<void> {
  await confirmed(options, async () => checkStatus(path, await sendSignedIn(path, options)));
}
