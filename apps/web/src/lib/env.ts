import { z } from 'zod';

const clerkProxyUrlSchema = z
  .string()
  .url('NEXT_PUBLIC_CLERK_PROXY_URL must be a valid URL')
  .refine(
    (value) => value.startsWith('https://') || value.startsWith('http://'),
    'NEXT_PUBLIC_CLERK_PROXY_URL must use http:// or https://',
  );

export function getClerkProxyUrl(
  rawValue: string | undefined = process.env.NEXT_PUBLIC_CLERK_PROXY_URL,
): string | undefined {
  const trimmed = rawValue?.trim();
  if (!trimmed) {
    return undefined;
  }

  const parsed = clerkProxyUrlSchema.safeParse(trimmed);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Invalid NEXT_PUBLIC_CLERK_PROXY_URL: ${message}`);
  }

  return parsed.data;
}
