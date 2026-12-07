'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { api, TOKEN_KEY } from '../lib/api';
export function AuthForm({ register = false }: { register?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (new TextEncoder().encode(password).length > 72) { setError('Password must be at most 72 bytes.'); setBusy(false); return; }
    try {
      const result = await api<{ access_token: string }>(`/auth/${register ? 'register' : 'login'}`, { method: 'POST', body: JSON.stringify({ email: form.get('email'), password, ...(register ? { name: form.get('name') } : {}) }) });
      localStorage.setItem(TOKEN_KEY, result.access_token);
      router.replace('/projects');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to sign in.'); }
    finally { setBusy(false); }
  }
  return <main className="auth"><Link className="brand-mark" href="/">REDLINE</Link><h1>{register ? 'Create your account' : 'Welcome back'}</h1><p className="page-intro">{register ? 'A fresh space for your work and the people reviewing it.' : 'Your projects, conversations and next steps are waiting.'}</p>
    <form onSubmit={submit}>
      {register && <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={8} maxLength={72} /></label>
      {register && <small>Use at least 8 characters (maximum 72 bytes).</small>}
      {error && <p role="alert" className="error">{error}</p>}
      <button disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Log in'}</button>
    </form>
    <p>{register ? 'Already registered?' : 'New here?'} <Link href={register ? '/login' : '/register'}>{register ? 'Log in' : 'Create an account'}</Link></p>
  </main>;
}
