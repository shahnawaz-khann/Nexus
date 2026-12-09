import type { ApiErrorResponse, ApiSuccessResponse } from '@nexus/shared';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly correlationId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    correlationId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.correlationId = correlationId;
  }
}

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  token: string | null;
  organizationId?: string | null;
  workspaceId?: string | null;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions,
): Promise<ApiSuccessResponse<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.organizationId) {
    headers['X-Organization-Id'] = options.organizationId;
  }
  if (options.workspaceId) {
    headers['X-Workspace-Id'] = options.workspaceId;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const payload = (await res.json().catch(() => null)) as
    | ApiSuccessResponse<T>
    | ApiErrorResponse
    | null;

  if (!res.ok || !payload || !payload.success) {
    const errPayload = payload as ApiErrorResponse | null;
    throw new ApiClientError(
      res.status,
      errPayload?.error?.code ?? 'HTTP_ERROR',
      errPayload?.error?.message ?? `Request failed with status ${res.status}`,
      errPayload?.error?.details,
      errPayload?.correlationId,
    );
  }

  return payload;
}

export async function downloadReportCsv(
  reportId: string,
  options: { token: string; organizationId: string; workspaceId: string },
): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/reports/${reportId}/export`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${options.token}`,
      'X-Organization-Id': options.organizationId,
      'X-Workspace-Id': options.workspaceId,
    },
  });
  if (!res.ok) {
    throw new ApiClientError(res.status, 'EXPORT_FAILED', 'Failed to export report CSV');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-report-${reportId.slice(0, 8)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
