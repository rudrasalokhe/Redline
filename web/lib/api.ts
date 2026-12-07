export const TOKEN_KEY = 'image-review-token';
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3002'}${path}`, {
    ...options, cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) {
      localStorage.removeItem(TOKEN_KEY);
      window.location.replace('/login');
    }
    throw new ApiError(Array.isArray(data?.message) ? data.message.join('. ') : data?.message ?? 'Request failed. Please try again.', response.status);
  }
  return data as T;
}
