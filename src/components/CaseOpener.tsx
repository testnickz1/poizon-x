'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Coins, Gift, PackageCheck, Plane, ShieldCheck, Sparkles } from 'lucide-react';
import { openCaseAction } from '@/app/(app)/actions';

export type Phase = 'idle' | 'shake' | 'burst' | 'reveal';
export type PrizeView = { name: string; kind: string; amount: number; chance: number; perkDays: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

export function PrizeIcon({ kind, size = 28 }: { kind: string; size?: number }) {
  if (kind === 'money') return <Coins size={size} />;
  if (kind === 'free_delivery') return <Plane size={size} />;
  if (kind === 'free_insurance') return <ShieldCheck size={size} />;
  if (kind === 'free_processing') return <PackageCheck size={size} />;
  if (kind === 'gift') return <Gift size={size} />;
  return <Sparkles size={size} />;
}

/** Редкость приза по шансу выпадения: чем реже, тем «дороже» оформление карточки. */
export function rarityOf(chance: number): { key: 'epic' | 'rare' | 'common'; label: string } {
  if (chance <= 5) return { key: 'epic', label: 'Редкий приз' };
  if (chance <= 12) return { key: 'rare', label: 'Необычный приз' };
  return { key: 'common', label: 'Ваш приз' };
}

// Детерминированные «случайные» числа: разметка одинакова на сервере и в браузере (без расхождений при гидрации)
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Премиальный Mystery Box: чёрный корпус с бирюзовым неоном, золотая лента, знак X, свечение и искры. Только рисунок. */
export function MysteryBox({ phase }: { phase: Phase }) {
  const sparks = Array.from({ length: 26 }, (_, i) => {
    const a = (i / 26) * Math.PI * 2 + rnd(i, 1) * 0.4;
    const r = 80 + rnd(i, 2) * 90;
    return { dx: Math.round(Math.cos(a) * r), dy: Math.round(Math.sin(a) * r * 0.8 - 40), d: Math.round(rnd(i, 3) * 160), s: 0.6 + rnd(i, 4) * 0.9, gold: i % 3 !== 0 };
  });
  const dust = Array.from({ length: 12 }, (_, i) => ({ l: 8 + rnd(i, 5) * 84, t: 18 + rnd(i, 6) * 66, d: rnd(i, 7) * 5, s: 2 + rnd(i, 8) * 3 }));
  return (
    <div className={`mbox ${phase}`} aria-hidden="true">
      <div className="mbox-rays" />
      <div className="mbox-glow" />
      <div className="mbox-ring" />
      <div className="mbox-ring r2" />
      <div className="mbox-beam" />
      <svg viewBox="22 18 196 196" className="mbox-svg">
        <defs>
          <linearGradient id="mbTop" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#9bfbf6" />
            <stop offset="0.5" stopColor="#27cfc9" />
            <stop offset="1" stopColor="#0d6f73" />
          </linearGradient>
          <linearGradient id="mbSheen" x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.08" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="mbLeft" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1a4b56" />
            <stop offset="0.45" stopColor="#0c2a32" />
            <stop offset="1" stopColor="#031014" />
          </linearGradient>
          <linearGradient id="mbRight" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0e2f37" />
            <stop offset="0.5" stopColor="#071c21" />
            <stop offset="1" stopColor="#010607" />
          </linearGradient>
          <linearGradient id="mbGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff6cf" />
            <stop offset="0.45" stopColor="#e9c76f" />
            <stop offset="1" stopColor="#9b6f1d" />
          </linearGradient>
          <radialGradient id="mbFloor" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#21d4d0" stopOpacity="0.55" />
            <stop offset="0.7" stopColor="#21d4d0" stopOpacity="0.12" />
            <stop offset="1" stopColor="#21d4d0" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="mbOpen" cx="0.5" cy="0.5" r="0.6">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.45" stopColor="#bffcf8" />
            <stop offset="1" stopColor="#21d4d0" />
          </radialGradient>
          <filter id="mbGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g className="mbox-floor">
          <ellipse cx="120" cy="206" rx="104" ry="26" fill="url(#mbFloor)" />
          <ellipse cx="120" cy="204" rx="86" ry="21" fill="none" stroke="#21d4d0" strokeOpacity="0.45" strokeWidth="1" />
          <ellipse cx="120" cy="204" rx="104" ry="26" fill="none" stroke="#e9c76f" strokeOpacity="0.35" strokeWidth="0.8" strokeDasharray="3 5" />
          <ellipse cx="120" cy="200" rx="72" ry="15" fill="#000" opacity="0.5" />
        </g>

        <g className="mbox-body">
          <polygon className="mbox-open" points="56,90 120,58 184,90 120,122" fill="url(#mbOpen)" filter="url(#mbGlow)" />
          <polygon points="56,90 120,122 120,194 56,162" fill="url(#mbLeft)" stroke="#21d4d0" strokeOpacity="0.5" strokeWidth="1" />
          <polygon points="120,122 184,90 184,162 120,194" fill="url(#mbRight)" stroke="#21d4d0" strokeOpacity="0.35" strokeWidth="1" />
          <polygon points="68,106 110,127 110,176 68,155" fill="none" stroke="#21d4d0" strokeOpacity="0.28" strokeWidth="0.8" />
          <polygon points="130,127 172,106 172,155 130,176" fill="none" stroke="#21d4d0" strokeOpacity="0.2" strokeWidth="0.8" />
          <polygon points="108,116 120,122 120,194 108,188" fill="url(#mbGold)" />
          <polygon points="120,122 132,116 132,188 120,194" fill="url(#mbGold)" opacity="0.78" />
          <polyline points="56,162 120,194 184,162" fill="none" stroke="#21d4d0" strokeWidth="1.6" strokeOpacity="0.85" filter="url(#mbGlow)" />
          <line x1="56" y1="90" x2="56" y2="162" stroke="url(#mbGold)" strokeWidth="2.2" />
          <line x1="184" y1="90" x2="184" y2="162" stroke="url(#mbGold)" strokeWidth="2.2" opacity="0.7" />
        </g>

        <g className="mbox-lid">
          <polygon points="50,70 120,104 120,120 50,86" fill="url(#mbLeft)" stroke="#21d4d0" strokeOpacity="0.8" strokeWidth="1" />
          <polygon points="120,104 190,70 190,86 120,120" fill="url(#mbRight)" stroke="#21d4d0" strokeOpacity="0.55" strokeWidth="1" />
          <polygon points="120,36 190,70 120,104 50,70" fill="url(#mbTop)" stroke="#e8fffe" strokeOpacity="0.75" strokeWidth="1" />
          <polygon points="120,36 168,59 120,76 72,59" fill="url(#mbSheen)" />
          <polygon points="108,41.8 132,41.8 132,98.2 108,98.2" fill="url(#mbGold)" opacity="0.95" />
          <polygon points="108,98 120,104 120,120 108,114" fill="url(#mbGold)" />
          <polygon points="120,104 132,98 132,114 120,120" fill="url(#mbGold)" opacity="0.78" />
          <polyline points="50,86 120,120 190,86" fill="none" stroke="#9bfbf6" strokeWidth="1.8" strokeOpacity="0.9" filter="url(#mbGlow)" className="mbox-seam" />
          <polygon points="120,55 143,70 120,85 97,70" fill="#02090b" stroke="url(#mbGold)" strokeWidth="1.6" />
          <path d="M112 63.5 L128 76.5 M128 63.5 L112 76.5" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" />
        </g>
      </svg>
      {dust.map((p, i) => (
        <b key={i} className="dust" style={{ left: `${p.l}%`, top: `${p.t}%`, width: p.s, height: p.s, animationDelay: `${p.d}s` }} />
      ))}
      {sparks.map((s, i) => (
        <i
          key={i}
          className={`spark${s.gold ? '' : ' teal'}`}
          style={{ ['--dx' as string]: `${s.dx}px`, ['--dy' as string]: `${s.dy}px`, ['--s' as string]: s.s, animationDelay: `${s.d}ms` }}
        />
      ))}
    </div>
  );
}

/** Карточка выпавшего приза: оформление зависит от редкости. */
export function PrizeCard({ prize, onDone }: { prize: PrizeView; onDone?: () => void }) {
  const rar = rarityOf(prize.chance);
  const confetti = Array.from({ length: 22 }, (_, i) => ({ x: Math.round((rnd(i, 11) - 0.5) * 300), r: Math.round(rnd(i, 12) * 540 - 270), d: Math.round(rnd(i, 13) * 500), gold: i % 2 === 0 }));
  return (
    <div className={`prize-card r-${rar.key}`} role="status">
      <div className="prize-rays" />
      <div className="confetti" aria-hidden="true">
        {confetti.map((c, i) => (
          <i key={i} className={c.gold ? 'g' : ''} style={{ ['--x' as string]: `${c.x}px`, ['--r' as string]: `${c.r}deg`, animationDelay: `${c.d}ms` }} />
        ))}
      </div>
      <span className="rarity">{rar.label}</span>
      <div className="prize-medal">
        <div className="prize-ico"><PrizeIcon kind={prize.kind} size={36} /></div>
      </div>
      <h2 className="prize-name">{prize.kind === 'money' ? `+${fmt(prize.amount)} ₽` : prize.name}</h2>
      <div className="prize-sub">{prize.kind === 'money' ? 'уже на вашем балансе' : `действует ${prize.perkDays} дн.`}</div>
      <p className="small muted prize-note">
        {prize.kind === 'money'
          ? 'Ими можно оплатить заказ и доставку.'
          : 'Применится автоматически к вашему следующему отправлению.'}
      </p>
      <div className="xs muted">Шанс выпадения: {fmt(prize.chance)}%</div>
      {onDone && (
        <button type="button" className="btn primary block" onClick={onDone}>
          Отлично!
        </button>
      )}
    </div>
  );
}

/** Подпись под роликом: редкость и условия приза (само название выводится на билете в ролике). */
function PrizeInfo({ prize, onDone }: { prize: PrizeView; onDone?: () => void }) {
  const rar = rarityOf(prize.chance);
  return (
    <div className={`prize-info r-${rar.key}`} role="status">
      <span className="rarity">{rar.label}</span>
      <p className="small muted prize-note">
        {prize.kind === 'money' ? 'Ими можно оплатить заказ и доставку.' : 'Применится автоматически к вашему следующему отправлению.'}
      </p>
      <div className="xs muted">Шанс выпадения: {fmt(prize.chance)}%</div>
      {onDone && (
        <button type="button" className="btn primary block" onClick={onDone}>
          Отлично!
        </button>
      )}
    </div>
  );
}

/**
 * Открытие кейса: приз выбирает сервер, здесь только проигрывание ролика и показ результата.
 * Ролик (public/cases/open.mp4) кончается чистым билетом, название приза накладывается на него.
 * Если видео не загрузилось или не запустилось, работает прежняя анимация MysteryBox.
 */
export default function CaseOpener({ grantId, name, hint, teasers = [] }: { grantId: string; name: string; hint?: string; teasers?: string[] }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState('');
  const [prize, setPrize] = useState<PrizeView | null>(null);
  const [videoOk, setVideoOk] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  async function open() {
    if (phase !== 'idle') return;
    setError('');
    setPhase('shake');
    const video = videoOk ? videoRef.current : null;
    let usedVideo = !!video;
    // ролик играет, пока сервер выбирает приз; к концу ролика (4,4 с) результат уже есть
    const played: Promise<unknown> = video
      ? new Promise<void>((resolve) => {
          const fail = () => {
            usedVideo = false;
            setVideoOk(false);
            resolve();
          };
          video.addEventListener('ended', () => resolve(), { once: true });
          video.addEventListener('error', fail, { once: true });
          video.currentTime = 0;
          video.play().catch(fail);
        })
      : sleep(1700);
    const [res] = await Promise.all([
      openCaseAction(grantId).catch(() => ({ ok: false as const, error: 'Нет связи с сервером. Попробуйте ещё раз' })),
      played,
    ]);
    if (!res.ok) {
      if (video) {
        video.pause();
        video.currentTime = 0;
      }
      setError(res.error);
      setPhase('idle');
      return;
    }
    setPrize(res.prize);
    if (usedVideo) {
      setPhase('reveal');
      return;
    }
    setPhase('burst');
    await sleep(900);
    setPhase('reveal');
  }

  const rar = prize ? rarityOf(prize.chance) : null;

  return (
    <div className="case-stage">
      {phase !== 'reveal' && <span className="case-eyebrow"><Gift size={13} /> Подарок</span>}
      {videoOk ? (
        <div className={`case-video ${phase}`}>
          <video ref={videoRef} src="/cases/open.mp4" poster="/cases/open-poster.jpg" muted playsInline preload="auto" aria-hidden="true" />
          {phase === 'reveal' && prize && rar && (
            <div className={`case-video-prize r-${rar.key}`} role="status">
              <b>{prize.kind === 'money' ? `+${fmt(prize.amount)} ₽` : prize.name}</b>
              <span>{prize.kind === 'money' ? 'уже на вашем балансе' : `действует ${prize.perkDays} дн.`}</span>
            </div>
          )}
        </div>
      ) : (
        <MysteryBox phase={phase} />
      )}
      {phase !== 'reveal' && (
        <div className="stack" style={{ textAlign: 'center', width: '100%' }}>
          <h2 className="case-title">{name}</h2>
          {hint && <p className="small muted">{hint}</p>}
          {teasers.length > 0 && (
            <div className="case-chips">
              {teasers.map((t) => <span key={t} className="case-chip">{t}</span>)}
            </div>
          )}
          <button type="button" className="btn primary block" onClick={open} disabled={phase !== 'idle'}>
            {phase === 'idle' ? 'Открыть кейс' : 'Открываем…'}
          </button>
          {error && <div className="alert error">{error}</div>}
        </div>
      )}
      {phase === 'reveal' && prize && (videoOk ? <PrizeInfo prize={prize} onDone={() => router.refresh()} /> : <PrizeCard prize={prize} onDone={() => router.refresh()} />)}
    </div>
  );
}
