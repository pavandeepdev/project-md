# API contract

The request and response format shared by the backend, the web frontend and the mobile app. Copy this file into every project. If code and this file disagree, fix one of them in the same pull request.

Rules marked **must** are checked in review. Code blocks that start with `// file:` are real files: copy them to that path.

## 1. Requests

| Topic | Rule |
| --- | --- |
| Base path | `/api/v1`. A breaking change gets `/api/v2`; adding an optional field is not breaking. |
| Resources | Plural, kebab-case nouns: `/projects`, `/projects/:id/team-members`. One level of nesting at most. |
| Actions that are not CRUD | `POST /projects/:id/archive` |
| Field names | camelCase in JSON and in query strings |
| IDs | UUID strings. Clients never parse them. |
| Dates | ISO 8601 in UTC: `2026-01-31T09:30:00.000Z`. Date only: `2026-01-31`. |
| Money | Integer minor units plus currency: `{ "amount": 1999, "currency": "EUR" }`. Never a float. |
| Missing values | `null` when the field exists but has no value. Do not omit fields from responses. |
| Bodies | JSON, except file uploads |

| Method | Use | Success status |
| --- | --- | --- |
| `GET` | Read. Never changes data. | 200 |
| `POST` | Create, or run an action | 201 when it creates, otherwise 200 |
| `PATCH` | Change only the fields sent | 200 |
| `PUT` | Replace the whole resource | 200 |
| `DELETE` | Delete | 200 with `data: null` |

The API never answers 204. Every JSON response has a body, so clients need only one parser.

**Lists.** `GET /projects?page=1&limit=20&sort=-createdAt&status=active&q=website`

- `page` starts at 1. `limit` defaults to 20 and is capped at 100.
- `sort` takes a field from an allow-list. A leading `-` means descending.
- Filters are plain query parameters. Repeat a parameter for several values: `status=active&status=paused`.
- For feeds and very large tables use `cursor` in place of `page`.

**Retry safety.** Payments, orders and anything else that must not happen twice **must** require an `Idempotency-Key` header holding a UUID the client creates once per user action and reuses on retry.

## 2. Success response

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Project created",
  "data": { "id": "0b0f…", "name": "Website", "status": "active" }
}
```

A list adds `metadata`:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "OK",
  "data": [],
  "metadata": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
}
```

Cursor lists return `"metadata": { "limit": 20, "nextCursor": "…" }`, with `nextCursor: null` on the last page.

## 3. Error response

```json
{
  "success": false,
  "statusCode": 422,
  "code": "VALIDATION_FAILED",
  "message": "Check the highlighted fields",
  "errors": [{ "field": "name", "message": "Enter a project name" }],
  "requestId": "6f1c…"
}
```

- `code` is stable and in SCREAMING_SNAKE_CASE. Clients branch on `code`, never on `message`.
- `message` is safe to show to a user. No stack traces, SQL or internal names.
- `errors` is always an array. `field` is a dot path such as `address.city`, or `""` for the whole body.
- `requestId` matches the `X-Request-Id` response header and the server log line.

| Status | `code` | Meaning |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Malformed JSON |
| 401 | `UNAUTHORIZED` | Not signed in, or the session has expired |
| 403 | `FORBIDDEN` | Signed in, but not allowed |
| 404 | `NOT_FOUND` | Does not exist, or belongs to someone else |
| 409 | `CONFLICT` | Duplicate, or the resource changed meanwhile |
| 413 | `PAYLOAD_TOO_LARGE` | Body too large |
| 422 | `VALIDATION_FAILED` | A field failed validation |
| 429 | `TOO_MANY_REQUESTS` | Rate limited. Honour `Retry-After`. |
| 500 | `INTERNAL_SERVER_ERROR` | Bug on our side |

Add a specific code when a client must react differently, for example `PLAN_LIMIT_REACHED` with status 409.

This is a custom envelope rather than [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) problem details, because success and error responses then share one parser. For a public API used by third parties, choose RFC 9457.

## 4. Authentication

| Client | Credential | Stored in |
| --- | --- | --- |
| Web | Session cookie: `HttpOnly`, `Secure`, `SameSite=Lax` | The browser. JavaScript never sees it. |
| Mobile | 15-minute access token and a rotating refresh token | Access token in memory, refresh token in the device keychain |

**Must not:** put tokens in `localStorage`. Any script on the page can read them.

| Route | Body | `data` |
| --- | --- | --- |
| `POST /auth/sign-up` | `{ email, password }` | `null` |
| `POST /auth/sign-in` | `{ email, password }` | `null`, and sets the cookie |
| `POST /auth/sign-out` | none | `null` |
| `POST /auth/token` | `{ email, password }` | `{ accessToken, refreshToken, expiresIn }` |
| `POST /auth/token/refresh` | `{ refreshToken }` | A new pair. The old refresh token stops working. |
| `POST /auth/token/revoke` | `{ refreshToken }` | `null` |
| `GET /auth/me` | none | The signed-in user |

## 5. Shared client code

These files are identical in the web and mobile apps. Each app supplies only two of its own: `src/lib/api/client.ts`, which exports `apiRequest`, and `src/lib/notify.ts`, which shows a toast. Both are in the app guides.

```ts
// file: src/lib/api/contract.ts
import { type AxiosInstance, type AxiosRequestConfig, isAxiosError } from "axios";
import type { z } from "zod";

export interface PageMetadata {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface FieldError {
  field: string;
  message: string;
}

interface SuccessBody {
  success: true;
  statusCode: number;
  message: string;
  data: unknown;
  metadata?: PageMetadata;
}

interface ErrorBody {
  success: false;
  statusCode: number;
  code: string;
  message: string;
  errors: FieldError[];
  requestId?: string;
}

export interface ApiResult<TData> {
  data: TData;
  message: string;
  metadata?: PageMetadata;
}

/** Every failed request rejects with this class, whatever went wrong. */
export class ApiError extends Error {
  override name = "ApiError";

  constructor(
    message: string,
    /** HTTP status, or 0 when no response arrived. */
    readonly status: number,
    readonly code: string,
    readonly fieldErrors: FieldError[] = [],
    readonly requestId?: string,
  ) {
    super(message);
  }

  get isRetryable() {
    return this.status === 0 || this.status >= 500;
  }
}

function isErrorBody(body: unknown): body is ErrorBody {
  return typeof body === "object" && body !== null && "code" in body && "message" in body;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isAxiosError(error)) {
    if (!error.response) {
      return new ApiError("Can't reach the server. Check your connection and try again.", 0, "NETWORK_ERROR");
    }
    const { status, data } = error.response;
    if (isErrorBody(data)) {
      return new ApiError(data.message, status, data.code, data.errors ?? [], data.requestId);
    }
    return new ApiError("Something went wrong on our side. Try again.", status, "UNEXPECTED_RESPONSE");
  }
  return new ApiError("Something went wrong. Try again.", 0, "UNKNOWN");
}

export interface ApiRequestConfig<TData> extends AxiosRequestConfig {
  /** Checks `data` at runtime. Use it for every response the UI depends on. */
  schema?: z.ZodType<TData>;
}

export function createApiRequest(http: AxiosInstance) {
  return async function apiRequest<TData>({
    schema,
    ...config
  }: ApiRequestConfig<TData>): Promise<ApiResult<TData>> {
    let body: SuccessBody;
    try {
      body = (await http.request<SuccessBody>(config)).data;
    } catch (error) {
      throw toApiError(error);
    }
    if (!schema) return { ...body, data: body.data as TData };

    const parsed = schema.safeParse(body.data);
    if (!parsed.success) {
      console.error(`Response of ${config.url} does not match its schema`, parsed.error.issues);
      throw new ApiError("The server sent an unexpected answer.", body.statusCode, "INVALID_RESPONSE");
    }
    return { ...body, data: parsed.data };
  };
}

/** Drops empty filters so `?q=&status=` never reaches the API or the query key. */
export function cleanParams(params: object = {}): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ""),
  );
}
```

```ts
// file: src/hooks/api/use-fetch.ts
import {
  type UseInfiniteQueryOptions,
  type UseQueryOptions,
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "@/lib/api/client";
import { type ApiError, type ApiResult, cleanParams } from "@/lib/api/contract";

interface FetchOptions<TData> {
  url: string;
  params?: object;
  schema?: z.ZodType<TData>;
  enabled?: boolean;
}

interface FetchDataOptions<TData> extends FetchOptions<TData> {
  queryOptions?: Omit<UseQueryOptions<TData, ApiError>, "queryKey" | "queryFn" | "enabled">;
}

/** One resource. */
export function useFetchData<TData>({ url, params, schema, enabled, queryOptions }: FetchDataOptions<TData>) {
  const query = cleanParams(params);
  return useQuery<TData, ApiError>({
    ...queryOptions,
    enabled,
    queryKey: [url, query],
    queryFn: async ({ signal }) => (await apiRequest<TData>({ url, params: query, schema, signal })).data,
  });
}

interface FetchPaginatedOptions<TItem> extends Omit<FetchOptions<TItem>, "schema"> {
  /** Schema of one item, not of the array. */
  schema?: z.ZodType<TItem>;
  queryOptions?: Omit<UseQueryOptions<ApiResult<TItem[]>, ApiError>, "queryKey" | "queryFn" | "enabled">;
}

/** A page of a list. Keeps the previous page on screen while the next one loads. */
export function useFetchPaginatedData<TItem>({
  url,
  params,
  schema,
  enabled,
  queryOptions,
}: FetchPaginatedOptions<TItem>) {
  const query = cleanParams(params);
  return useQuery<ApiResult<TItem[]>, ApiError>({
    placeholderData: keepPreviousData,
    ...queryOptions,
    enabled,
    queryKey: [url, query],
    queryFn: ({ signal }) =>
      apiRequest<TItem[]>({ url, params: query, schema: schema && z.array(schema), signal }),
  });
}

interface FetchInfiniteOptions<TItem> extends Omit<FetchOptions<TItem>, "schema"> {
  schema?: z.ZodType<TItem>;
  queryOptions?: Omit<
    UseInfiniteQueryOptions<ApiResult<TItem[]>, ApiError, InfiniteData<ApiResult<TItem[]>>, readonly unknown[], number>,
    "queryKey" | "queryFn" | "enabled" | "initialPageParam" | "getNextPageParam"
  >;
}

/** Infinite scroll over a page-numbered list. */
export function useFetchInfiniteData<TItem>({
  url,
  params,
  schema,
  enabled,
  queryOptions,
}: FetchInfiniteOptions<TItem>) {
  const query = cleanParams(params);
  return useInfiniteQuery<
    ApiResult<TItem[]>,
    ApiError,
    InfiniteData<ApiResult<TItem[]>>,
    readonly unknown[],
    number
  >({
    ...queryOptions,
    enabled,
    queryKey: [url, query, "infinite"],
    initialPageParam: 1,
    queryFn: ({ signal, pageParam }) =>
      apiRequest<TItem[]>({
        url,
        params: { ...query, page: pageParam },
        schema: schema && z.array(schema),
        signal,
      }),
    getNextPageParam: ({ metadata }) =>
      metadata && metadata.page < metadata.totalPages ? metadata.page + 1 : undefined,
  });
}
```

```ts
// file: src/hooks/api/use-api-mutation.ts
import { type UseMutationOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";

import { apiRequest } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/contract";
import { notify } from "@/lib/notify";

export interface ApiMutationOptions<TData, TVariables> {
  /** A function when the URL depends on the call: `({ id }) => API.projects.detail(id)`. */
  url: string | ((variables: TVariables) => string);
  /** Picks the request body out of the variables. Defaults to all of them. */
  body?: (variables: TVariables) => unknown;
  headers?: Record<string, string>;
  schema?: z.ZodType<TData>;
  /** URLs whose cached queries are now stale. `/projects` also covers `/projects/:id`. */
  refetchQueries?: string[];
  onSuccess?: (data: TData, variables: TVariables) => void;
  onError?: (error: ApiError, variables: TVariables) => void;
  isShowSuccessMessage?: boolean;
  isShowErrorMessage?: boolean;
  mutationOptions?: Omit<
    UseMutationOptions<TData, ApiError, TVariables>,
    "mutationFn" | "onSuccess" | "onError"
  >;
}

/** Shared by the four method hooks. Features import those, not this one. */
export function useApiMutation<TData, TVariables>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  {
    url,
    body,
    headers,
    schema,
    refetchQueries = [],
    onSuccess,
    onError,
    isShowSuccessMessage = true,
    isShowErrorMessage = true,
    mutationOptions,
  }: ApiMutationOptions<TData, TVariables>,
) {
  const queryClient = useQueryClient();

  return useMutation<TData, ApiError, TVariables>({
    ...mutationOptions,
    mutationFn: async (variables) => {
      const result = await apiRequest<TData>({
        method,
        url: typeof url === "function" ? url(variables) : url,
        data: body ? body(variables) : variables,
        headers,
        schema,
      });
      if (isShowSuccessMessage) notify.success(result.message);
      return result.data;
    },
    onSuccess: (data, variables) => {
      if (refetchQueries.length > 0) {
        void queryClient.invalidateQueries({
          predicate: ({ queryKey: [key] }) =>
            typeof key === "string" && refetchQueries.some((stale) => key === stale || key.startsWith(`${stale}/`)),
        });
      }
      onSuccess?.(data, variables);
    },
    onError: (error, variables) => {
      if (isShowErrorMessage) notify.error(error.message);
      onError?.(error, variables);
    },
  });
}
```

```ts
// file: src/hooks/api/use-post.ts
import { type ApiMutationOptions, useApiMutation } from "./use-api-mutation";

export function usePostData<TData = unknown, TVariables = void>(options: ApiMutationOptions<TData, TVariables>) {
  return useApiMutation("POST", options);
}
```

```ts
// file: src/hooks/api/use-put.ts
import { type ApiMutationOptions, useApiMutation } from "./use-api-mutation";

export function usePutData<TData = unknown, TVariables = void>(options: ApiMutationOptions<TData, TVariables>) {
  return useApiMutation("PUT", options);
}
```

```ts
// file: src/hooks/api/use-patch.ts
import { type ApiMutationOptions, useApiMutation } from "./use-api-mutation";

export function usePatchData<TData = unknown, TVariables = void>(options: ApiMutationOptions<TData, TVariables>) {
  return useApiMutation("PATCH", options);
}
```

```ts
// file: src/hooks/api/use-delete.ts
import { type ApiMutationOptions, useApiMutation } from "./use-api-mutation";

/** Sends no body. The variables only build the URL. */
export function useDeleteData<TVariables = string>(options: Omit<ApiMutationOptions<null, TVariables>, "body">) {
  return useApiMutation<null, TVariables>("DELETE", { ...options, body: () => undefined });
}
```

```ts
// file: src/lib/api/apply-field-errors.ts
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

import type { ApiError } from "./contract";

/** Shows the server's 422 errors under the matching inputs. */
export function applyFieldErrors<TValues extends FieldValues>(
  form: Pick<UseFormReturn<TValues>, "setError" | "getValues">,
  error: ApiError,
) {
  const names = Object.keys(form.getValues());
  for (const { field, message } of error.fieldErrors) {
    if (names.includes(field.split(".")[0] ?? "")) {
      form.setError(field as Path<TValues>, { type: "server", message });
    }
  }
}
```

### A feature service

Components never see a URL. They call these hooks.

```ts
// file: src/features/projects/project.schemas.ts
import { z } from "zod";

export const projectStatusSchema = z.enum(["active", "paused", "archived"]);

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: projectStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof projectSchema>;

export const projectFormSchema = z.object({
  name: z.string().trim().min(1, "Enter a project name").max(80, "Use 80 characters or fewer"),
});
export type ProjectFormValues = z.infer<typeof projectFormSchema>;
```

```ts
// file: src/features/projects/project.service.ts
import { API } from "@/config/api-endpoints";
import { useDeleteData } from "@/hooks/api/use-delete";
import { useFetchData, useFetchInfiniteData, useFetchPaginatedData } from "@/hooks/api/use-fetch";
import { usePatchData } from "@/hooks/api/use-patch";
import { usePostData } from "@/hooks/api/use-post";

import { type Project, type ProjectFormValues, projectSchema } from "./project.schemas";

export interface ProjectListParams {
  page?: number;
  limit?: number;
  q?: string;
  status?: Project["status"];
}

export const useGetProjects = (params: ProjectListParams) =>
  useFetchPaginatedData<Project>({ url: API.projects.list, params, schema: projectSchema });

export const useGetInfiniteProjects = (params: Omit<ProjectListParams, "page"> = {}) =>
  useFetchInfiniteData<Project>({ url: API.projects.list, params, schema: projectSchema });

export const useGetProject = (id: string) =>
  useFetchData<Project>({ url: API.projects.detail(id), schema: projectSchema });

export const useCreateProject = () =>
  usePostData<Project, ProjectFormValues>({
    url: API.projects.list,
    schema: projectSchema,
    refetchQueries: [API.projects.list],
  });

export const useUpdateProject = () =>
  usePatchData<Project, { id: string; payload: Partial<ProjectFormValues> }>({
    url: ({ id }) => API.projects.detail(id),
    body: ({ payload }) => payload,
    schema: projectSchema,
    refetchQueries: [API.projects.list],
  });

export const useDeleteProject = () =>
  useDeleteData({
    url: (id) => API.projects.detail(id),
    refetchQueries: [API.projects.list],
  });
```

```ts
// file: src/config/api-endpoints.ts
/** The only place that knows URLs. Grouped by feature. */
export const API = {
  auth: {
    signUp: "/auth/sign-up",
    signIn: "/auth/sign-in",
    signOut: "/auth/sign-out",
    token: "/auth/token",
    refresh: "/auth/token/refresh",
    revoke: "/auth/token/revoke",
    me: "/auth/me",
  },
  projects: {
    list: "/projects",
    detail: (id: string) => `/projects/${id}`,
  },
} as const;
```

### Rules

- Query keys are `[url, params]`. The hooks build them; feature code never writes a query key.
- Pass `onSuccess` and `onError` as their own options. `mutationOptions` cannot override them, so the cache refresh and the toast always run.
- Closing a dialog after saving belongs in the `mutate(values, { onSuccess })` call, not in the service.
- Never show `error.stack` or a raw exception. `ApiError.message` is always safe to display.
