'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';

type Tg = { initData?: string; initDataUnsafe?: { user?: { first_name?: string; last_name?: string; username?: string }; start_param?: string } };
const getTg = (): Tg | undefined => (window as unknown as { Telegram?: { WebApp?: Tg } }).Telegram?.WebApp;

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return (await res.json().catch(() => ({ ok: false, error: 'Ошибка сети' }))) as { ok: boolean; error?: string; exists?: boolean; verify?: boolean; email?: string };
}

export default function AuthForm({ brand, prefix, manager, initialRef }: { brand: string; prefix: string; manager: string; initialRef: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [initData, setInitData] = useState('');
  const [tgName, setTgName] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agree, setAgree] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState(''); // непусто — показываем ввод кода из письма
  const [code, setCode] = useState('');
  const [info, setInfo] = useState('');

  const enter = () => {
    router.replace('/home');
    router.refresh();
  };

  useEffect(() => {
    const tg = getTg();
    const data = tg?.initData || '';
    if (!data) {
      setBooting(false);
      return;
    }
    setInitData(data);
    const u = tg?.initDataUnsafe?.user;
    const display = [u?.first_name, u?.last_name].filter(Boolean).join(' ') || u?.username || '';
    setTgName(display);
    setName(display);
    // После выхода (?out=1) автологин по Telegram не делаем, иначе выход сразу отменяется
    if (new URLSearchParams(window.location.search).get('out')) {
      setBooting(false);
      return;
    }
    // Тихий автологин: только существующий аккаунт
    post('/api/auth/telegram', { initData: data, onlyExisting: true }).then((r) => {
      if (r.ok) enter();
      else setBooting(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ref = initialRef || '';

  async function viaTelegram() {
    if (!agree) return setError('Подтвердите согласие с офертой, условиями и политикой');
    setBusy(true);
    setError('');
    const r = await post('/api/auth/telegram', { initData, ref });
    setBusy(false);
    if (r.ok) enter();
    else setError(r.error || 'Не удалось войти через Telegram');
  }

  async function viaEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!agree) return setError('Подтвердите согласие с офертой, условиями и политикой');
    setBusy(true);
    setError('');
    const r =
      mode === 'login'
        ? await post('/api/auth/login', { email, password, initData })
        : await post('/api/auth/register', { name, email, password, ref, initData });
    setBusy(false);
    if (r.verify && r.email) {
      setVerifyEmail(r.email);
      setCode('');
      setError('');
      setInfo('Мы отправили код на ' + r.email);
      return;
    }
    if (r.ok) enter();
    else setError(r.error || 'Ошибка');
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await post('/api/auth/verify', { email: verifyEmail, code });
    setBusy(false);
    if (r.ok) enter();
    else setError(r.error || 'Неверный код');
  }

  async function resendCode() {
    setBusy(true);
    setError('');
    const r = await post('/api/auth/resend', { email: verifyEmail });
    setBusy(false);
    if (r.ok) setInfo('Код отправлен ещё раз. Проверьте почту и папку «Спам»');
    else setError(r.error || 'Не удалось отправить код');
  }

  if (booting) {
    return (
      <div className="auth center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.jpg" alt={brand} className="logo-lg" width={112} height={112} />
        <p className="muted">Загрузка…</p>
      </div>
    );
  }

  if (verifyEmail) {
    return (
      <div className="auth">
        <div className="center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.jpg" alt={brand} className="logo-lg" width={112} height={112} />
          <h1 style={{ marginTop: 12 }}>Подтвердите почту</h1>
          <p className="muted small" style={{ marginTop: 6 }}>{info}</p>
        </div>
        {error && <div className="alert error">{error}</div>}
        <form className="stack" onSubmit={confirmCode}>
          <label className="field">
            <span>Код из письма</span>
            <input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" placeholder="000000" required />
          </label>
          <button className="btn primary block" disabled={busy}>{busy ? 'Подождите…' : 'Подтвердить'}</button>
          <button type="button" className="btn ghost block" onClick={resendCode} disabled={busy}>Отправить код ещё раз</button>
          <button type="button" className="btn ghost block" onClick={() => { setVerifyEmail(''); setError(''); setInfo(''); }}>Назад</button>
        </form>
      </div>
    );
  }

  const inTelegram = Boolean(initData);

  return (
    <div className="auth">
      <div className="center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.jpg" alt={brand} className="logo-lg" width={112} height={112} />
        <h1 style={{ marginTop: 12 }}>{brand}</h1>
        <p className="muted small" style={{ marginTop: 6 }}>
          {mode === 'login' ? 'Выкуп и доставка товаров из Китая' : `Займёт минуту. Личный номер ${prefix}-*** выдадим сразу`}
        </p>
      </div>

      <div className="seg">
        <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>
          Вход
        </button>
        <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>
          Регистрация
        </button>
      </div>

      {error && <div className="alert error">{error}</div>}

      {inTelegram && (
        <>
          <button type="button" className="tg-card" onClick={viaTelegram} disabled={busy}>
            <Send size={26} />
            <span>
              <b>{mode === 'login' ? 'Войти через Telegram' : 'Создать через Telegram'}</b>
              <span style={{ opacity: 0.85, fontSize: 13 }}>
                {mode === 'login' ? `как ${tgName || 'ваш аккаунт'} · без пароля` : 'в одно нажатие'}
              </span>
            </span>
          </button>
          <div className="divider">или по почте</div>
        </>
      )}

      <form className="stack" onSubmit={viaEmail}>
        {mode === 'register' && (
          <label className="field">
            <span>Имя</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </label>
        )}
        <label className="field">
          <span>Почта</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label className="field">
          <span>Пароль</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'register' ? 8 : undefined}
            required
          />
        </label>

        {mode === 'login' && manager && (
          <p className="small muted">
            Забыли пароль?{' '}
            <a href={manager} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
              Напишите в поддержку
            </a>
          </p>
        )}
        {mode === 'register' && inTelegram && (
          <p className="small muted">Уже есть аккаунт по почте? Войдите — Telegram привяжется к нему.</p>
        )}

        <label className="check">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span className="small muted">Я согласен с офертой, условиями использования и политикой конфиденциальности</span>
        </label>

        <button className="btn primary block" disabled={busy}>
          {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </button>
      </form>
    </div>
  );
}