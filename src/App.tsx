import { useEffect, useRef, useState } from 'react';

import imgLoading from './assets/loading.webp';
import imgWreath from './assets/wreath.webp';
import imgSanta from './assets/santa.webp';

// 화면에 보이는 이름, 문구, 금액은 모두 Google Sheet에서 내려옵니다(Apps Script 경유). 아래 값은 불러오기 전의 기본값입니다.
type Config = { title: string; year: string; maxPrice: number; msgMax: number; open: boolean; round: string; participants: string[]; steps: string[]; rules: string[]; total: number };
const DEFAULTS: Config = {
  title: '서지실 송년회', year: '2026', maxPrice: 25000, msgMax: 300, open: true, round: '1', participants: [], total: 0,
  steps: [
    '포장한 선물을 이름표 없이 한곳에 모읍니다.',
    '번호를 뽑아 순서를 정합니다.',
    '1번이 선물 하나를 골라 모두 앞에서 엽니다.',
    '2번부터는 새 선물을 열거나, 이미 열린 다른 사람의 선물을 빼앗습니다.',
    '빼앗긴 사람은 바로 다시 고릅니다. 누군가 새 선물을 열면 그 차례가 끝납니다.',
    '모두 끝나면 1번에게 선물을 맞바꿀 기회가 한 번 주어집니다.',
  ],
  rules: [
    '선물은 25,000원 이하, 반드시 포장합니다.',
    '한 선물은 두 번까지만 빼앗기고, 그 뒤에는 주인이 확정됩니다.',
    '방금 빼앗긴 선물은 바로 되찾을 수 없습니다.',
    '자기가 가져온 선물은 고르지 않습니다.',
  ],
};
// 이 브라우저에서 이미 편지를 남긴 동료 이름만 기억합니다. 편지 내용은 브라우저에 남기지 않습니다.
const STORAGE_KEY = 'seoji-party-sent';
// localStorage가 막힌 브라우저를 대비해 cookie에도 같은 값을 둡니다.
const COOKIE_AGE = 60 * 60 * 24 * 60;
function readStore(): string {
  try { const value = localStorage.getItem(STORAGE_KEY); if (value) return value; } catch { /* 다음 저장소 확인 */ }
  try {
    const hit = document.cookie.split('; ').find(part => part.startsWith(STORAGE_KEY + '='));
    return hit ? decodeURIComponent(hit.slice(STORAGE_KEY.length + 1)) : '';
  } catch { return ''; }
}
function readSent(round: string): string[] {
  try {
    const data = JSON.parse(readStore() || '{}');
    return data && data.round === round && Array.isArray(data.names) ? data.names.filter((v: unknown) => typeof v === 'string') : [];
  } catch { return []; }
}
function writeSent(round: string, names: string[]) {
  const value = JSON.stringify({ round, names });
  try { localStorage.setItem(STORAGE_KEY, value); } catch { /* cookie로 대신 저장 */ }
  try { document.cookie = `${STORAGE_KEY}=${encodeURIComponent(value)}; max-age=${COOKIE_AGE}; path=/; SameSite=None; Secure`; } catch { /* 저장이 모두 막힌 브라우저에서는 표시만 생략 */ }
}
// 직전에 받은 설정을 브라우저에 보관해 두었다가, 다음 접속 때 서버 응답을 기다리지 않고 먼저 보여 준다.
const CONFIG_KEY = 'seoji-party-config';
function isConfig(value: any): value is Config {
  return !!value && Array.isArray(value.participants) && Array.isArray(value.steps) && Array.isArray(value.rules) && typeof value.round === 'string';
}
const BOOT: Config | null = (() => {
  try { const value = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null'); return isConfig(value) ? value : null; } catch { return null; }
})();
function cacheConfig(config: Config) {
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)); } catch { /* 보관이 막힌 브라우저에서는 생략 */ }
}
// 서버는 Google Apps Script 웹 앱입니다. 주소는 config.json의 apiUrl에 적습니다.
let apiUrl: string | null = null;
async function getApiUrl(): Promise<string> {
  if (apiUrl === null) {
    const response = await fetch('./config.json', { cache: 'no-store' });
    apiUrl = String((await response.json()).apiUrl || '').trim();
  }
  if (!apiUrl) throw new Error('NO_API');
  return apiUrl;
}
// POST 본문은 text/plain으로 보내 CORS 사전 요청을 피합니다. Apps Script가 JSON으로 읽습니다.
async function api<T>(action: string, payload?: Record<string, unknown>): Promise<T> {
  const url = await getApiUrl();
  const response = payload === undefined
    ? await fetch(`${url}?action=${encodeURIComponent(action)}`)
    : await fetch(url, { method: 'POST', body: JSON.stringify({ action, ...payload }) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<T>;
}
type ConfigResult = { ok: boolean; error?: string; config?: Config };
type SendResult = { ok: boolean; error?: string; total?: number };
const paper = {
  backgroundColor: '#fffaf3',
  backgroundImage: 'radial-gradient(#73623b20 1px,transparent 1px)',
  backgroundSize: '8px 8px',
};
const tartan = {
  backgroundColor: '#183f34',
  backgroundImage: 'repeating-linear-gradient(0deg,transparent 0 27px,#9a262cc9 27px 48px,transparent 48px 53px,#d6b66a66 53px 55px,transparent 55px 79px),repeating-linear-gradient(90deg,transparent 0 26px,#9a262cbb 26px 47px,transparent 47px 53px,#d6b66a66 53px 55px,transparent 55px 79px)',
};
function Icon({ kind, className = '' }: { kind: 'arrow' | 'back' | 'check' | 'mail' | 'lock'; className?: string }) {
  const paths = {
    arrow: 'M3 11h14V8h-3V5h3v3h3v3h3v3h-3v3h-3v3h-3v-3h3v-3H3z',
    back: 'M21 11H7V8h3V5H7v3H4v3H1v3h3v3h3v3h3v-3H7v-3h14z',
    check: 'M2 11h3v3h3v3h3v-3h3v-3h3V8h3V5h3v6h-3v3h-3v3h-3v3H8v-3H5v-3H2z',
    mail: 'M2 5h20v15H2V5zm3 3v3h3v3h8v-3h3V8h-3v3H8V8H5zm0 6v3h14v-3h-3v3H8v-3H5z',
    lock: 'M8 2h8v3h3v6h3v12H2V11h3V5h3V2zm0 9h8V5H8v6zm2 3v6h4v-6h-4z',
  };
  return <svg viewBox="0 0 24 24" fill="currentColor" shapeRendering="crispEdges" aria-hidden="true" className={`h-5 w-5 shrink-0 ${className}`}><path fillRule="evenodd" d={paths[kind]} /></svg>;
}
function OriginalImage({ src, className, alt }: { src: string; className: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <svg role="img" aria-label="이미지를 불러오지 못했습니다" viewBox="0 0 100 100" className={className}><rect width="100" height="100" fill="#f8eedb" /><path d="M25 30h50v40H25z M25 30l25 25 25-25" stroke="#72583d" fill="none" /></svg>
    : <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
}
function PixelSpark({ className = '' }: { className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" shapeRendering="crispEdges" className={`h-6 w-6 shrink-0 ${className}`}><path fill="currentColor" d="M10 0h4v6h4v4h6v4h-6v4h-4v6h-4v-6H6v-4H0v-4h6V6h4z" /></svg>;
}
function Speaker({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`grid gap-1 ${className}`}>
    {Array.from({ length: 6 }, (_, i) => <span key={i} className="h-0.5 rounded-full bg-[#463c31] shadow-[0_1px_0_#fff9dd]" />)}
  </div>;
}
function Screw() {
  return <span aria-hidden="true" className="flex h-2 w-2 items-center justify-center rounded-full bg-[#9d947d] shadow-[inset_0_1px_1px_#4c4335,0_1px_0_#fff9df]"><span className="h-px w-1 rotate-45 bg-[#554d40]" /></span>;
}
function Decorations() {
  return <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    {Array.from({ length: 18 }, (_, i) =>
      <span key={i} className="absolute text-[#ffde8c] motion-safe:animate-[twinkle_4.8s_ease-in-out_infinite]" style={{ left: i % 2 ? '95%' : '2%', top: 44 + Math.floor(i / 2) * 112, animationDelay: `${i * -.71}s`, animationDuration: `${3.6 + i % 4 * .7}s` }}><span className="block motion-safe:animate-[star-drift_6s_ease-in-out_infinite]" style={{ animationDelay: `${-i * .93}s`, animationDuration: `${5 + i % 5}s` }}><PixelSpark className={i % 3 ? 'h-2 w-2' : 'h-3 w-3'} /></span></span>
    )}
  </div>;
}
function SuccessPopup({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    closeButton.current?.focus();
    return () => {
      element?.close();
      if (previous?.isConnected && !previous.matches(':disabled')) previous.focus();
      else document.querySelector<HTMLHeadingElement>('h1[tabindex]')?.focus();
    };
  }, []);
  return <dialog ref={dialog} aria-modal="true" aria-labelledby="saved-title" aria-describedby="saved-description" onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => {
    if (event.key === 'Tab') { event.preventDefault(); closeButton.current?.focus(); }
  }} className="fixed inset-0 m-auto max-h-[calc(100dvh-48px)] w-[calc(100%-48px)] max-w-[330px] overflow-y-auto border-[3px] border-[#742423] bg-[#fff5ee] p-0 font-sans text-[#3f3929] shadow-[6px_6px_0_#501918,0_20px_70px_#0008] backdrop:bg-[#2f1116c4] backdrop:backdrop-blur-[3px] motion-safe:animate-[popup-in_.28s_ease-out]">
    <div className="flex items-center justify-between border-b-[3px] border-[#742423] bg-[#f0d0c7] px-4 py-3 text-sm text-[#742423]"><span>따수운 마음 · 저장 완료</span><Icon kind="check" /></div>
    <div className="px-5 pb-6 pt-4 text-center">
      <div className="relative mx-auto mb-3 w-40">
        <OriginalImage src={imgSanta} alt="산타 옷을 입고 두 손을 든 원본 춘식이" className="h-40 w-40 object-contain" />
        <PixelSpark className="absolute -left-3 top-6 h-5 w-5 text-[#9b2722] motion-safe:animate-[star-drift_5s_ease-in-out_infinite]" />
        <PixelSpark className="absolute -right-2 bottom-5 h-4 w-4 text-[#aa4038] motion-safe:animate-[twinkle_4s_ease-in-out_infinite]" />
      </div>
      <h2 id="saved-title" className="text-[21px] leading-8 tracking-[-1px] text-[#891715]">당신의 마음이<br />잘 전달되었어요!</h2>
      <p id="saved-description" className="mt-3 text-xs leading-5 text-[#6e604a]">편지를 익명으로 보관했어요.<br />누가 썼는지는 기록되지 않아요.</p>
      <button ref={closeButton} type="button" onClick={onClose} className="mt-5 min-h-12 w-full border-2 border-[#5e201f] bg-[#963330] px-3 py-3 text-sm text-[#fff6e7] shadow-[3px_3px_0_#5e201f,inset_0_2px_0_#bb5a50] focus-visible:ring-2 focus-visible:ring-[#891715] focus-visible:ring-offset-2 active:translate-y-0.5">좋아요!</button>
    </div>
  </dialog>;
}
function PartyApp() {
  const [view, setView] = useState<'home' | 'rules'>('home');
  const [loading, setLoading] = useState(true);
  const [cfg, setCfg] = useState<Config>(BOOT ?? DEFAULTS);
  const [ready, setReady] = useState(!!BOOT);
  const [loadError, setLoadError] = useState('');
  const [sent, setSent] = useState<string[]>(() => BOOT ? readSent(BOOT.round).filter(name => BOOT.participants.includes(name)) : []);
  const [sending, setSending] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(0);
  const [showSuccess, setShowSuccess] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const scrollRoot = useRef<HTMLDivElement>(null);
  const available = cfg.participants.filter(name => !sent.includes(name));
  const canWrite = ready && cfg.open && available.length > 0;
  useEffect(() => {
    let alive = true;
    const load = () => api<ConfigResult>('config').then(result => {
      if (!alive) return;
      if (!result.ok || !result.config) { setLoadError(result.error || '행사 정보를 불러오지 못했어요.'); return; }
      const config = result.config;
      cacheConfig(config);
      setCfg(config);
      setSent(readSent(config.round).filter(name => config.participants.includes(name)));
      setSelected(current => current.filter(name => config.participants.includes(name)));
      setReady(true);
      setLoadError('');
    }).catch((reason: unknown) => { if (alive) setLoadError(reason instanceof Error && reason.message === 'NO_API' ? '아직 서버가 연결되지 않았어요. 준비가 끝나면 명단이 나타나요.' : '연결이 원활하지 않아요. 잠시 후 다시 열어 주세요.'); });
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 30000);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  function navigate(next: 'home' | 'rules') {
    setView(next);
    window.scrollTo({ top: 0, behavior: 'instant' });
    scrollRoot.current?.scrollTo({ top: 0, behavior: 'instant' });
    requestAnimationFrame(() => heading.current?.focus());
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSuccess(0);
    if (sending) return;
    if (!selected.length) { setError('편지를 받을 동료를 한 명 이상 골라주세요.'); return; }
    if (!message.trim()) { setError('전하고 싶은 마음을 적어주세요.'); return; }
    if (message.length > cfg.msgMax) { setError(`편지는 ${cfg.msgMax}자 이내로 적어주세요.`); return; }
    setSending(true);
    try {
      const result = await api<SendResult>('send', { recipients: selected, message: message.trim() });
      if (!result.ok) { setError(result.error || '편지를 보관하지 못했어요. 다시 눌러 주세요.'); return; }
      const updated = [...sent, ...selected];
      writeSent(cfg.round, updated);
      setSent(updated);
      setCfg(current => ({ ...current, total: result.total ?? current.total }));
      setSuccess(selected.length);
      setShowSuccess(true);
      setSelected([]);
      setMessage('');
      setError('');
    } catch { setError('연결이 원활하지 않아 편지를 보관하지 못했어요. 잠시 후 다시 눌러 주세요.'); }
    finally { setSending(false); }
  }
  if (loading) return <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#891715] font-sans md:h-full md:min-h-full">
    <OriginalImage src={imgLoading} alt="빨간 배경, 크리스마스 리스 속 원본 춘식이" className="absolute inset-0 mx-auto h-full w-full max-w-[494px] object-contain" />
    <div className="pointer-events-none absolute inset-y-0 left-1/2 w-full max-w-[480px] -translate-x-1/2" aria-hidden="true"><Decorations /></div>
    <div className="relative flex min-h-dvh w-full max-w-[494px] flex-col items-center justify-between px-7 pb-[max(32px,env(safe-area-inset-bottom))] pt-[max(44px,calc(env(safe-area-inset-top)+12px))] md:h-full md:min-h-full md:pt-14">
      <h1 className="text-center font-display text-[28px] leading-tight text-[#fff3da]"><span className="mb-2 block font-pixel text-sm tracking-[.3em]">{cfg.year}</span>{cfg.title}</h1>
      <button autoFocus onClick={() => { setLoading(false); requestAnimationFrame(() => heading.current?.focus()); }} className="flex min-h-12 w-full max-w-64 items-center justify-center gap-3 border-2 border-[#583222] bg-[#f2cc65] px-6 font-bold text-[#552219] shadow-[4px_4px_0_#4c1014,inset_3px_3px_0_#ffe8a5] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-[#891715] active:translate-y-1">파티 시작하기 <Icon kind="arrow" /></button>
    </div>
  </div>;
  return <div ref={scrollRoot} className="relative min-h-dvh overflow-x-hidden bg-[#891715] bg-[radial-gradient(#edb65a30_1px,transparent_1px)] bg-size-[8px_8px] font-sans text-[#3f3929] selection:bg-[#f2cd64] md:h-full md:min-h-0 md:overflow-y-auto md:overscroll-contain md:[scrollbar-width:none] md:[&::-webkit-scrollbar]:hidden">
    <main className="relative mx-auto min-h-dvh w-full max-w-[480px] px-5 pb-[max(28px,env(safe-area-inset-bottom))] pt-[max(44px,calc(env(safe-area-inset-top)+12px))] motion-safe:animate-[arrive_.4s_ease-out] md:min-h-full md:pt-14">
      <Decorations />
      <header className="relative mb-5 grid grid-cols-[44px_1fr_44px] items-center gap-2">
        <OriginalImage src={imgWreath} alt="리스 속 춘식이" className="h-11 w-11 object-contain" />
        <h1 ref={heading} tabIndex={-1} className="min-w-0 text-center font-display text-[22px] leading-relaxed tracking-[-1px] text-[#fff1cf] [text-shadow:2px_2px_0_#5b1713] outline-none"><span className="mr-2 text-sm text-[#ffe0a0]">{cfg.year}</span>{cfg.title}</h1>
        {view === 'rules'
          ? <button onClick={() => navigate('home')} aria-label="홈으로 돌아가기" className="flex min-h-11 min-w-11 items-center justify-center border-2 border-[#f2cd79] bg-[#6a1816] shadow-[2px_2px_0_#4e1714] focus-visible:ring-2 focus-visible:ring-white active:translate-y-0.5"><Icon kind="back" className="text-[#fff1cf]" /></button>
          : <span aria-hidden="true" className="h-11 w-11" />}
      </header>

      {view === 'home' ? <>
        <button onClick={() => navigate('rules')} className="group relative mb-8 block w-full rounded-[18px] border-2 border-[#3e3025] bg-[linear-gradient(145deg,#f3e8cc,#cfbda0)] p-2.5 text-left shadow-[0_6px_0_#8a7358,0_9px_0_#3e3025,0_14px_20px_#480e0c66,inset_0_2px_0_#fff8e3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:translate-y-1 motion-safe:transition-transform" aria-label="화이트 엘리펀트 자세한 진행 방법 보기">
          <div aria-hidden="true" className="absolute -bottom-3 left-10 h-2 w-9 rounded-b-sm bg-[#3e3025]" />
          <div aria-hidden="true" className="absolute -bottom-3 right-10 h-2 w-9 rounded-b-sm bg-[#3e3025]" />
          <div className="flex items-stretch gap-2.5">
            <div className="min-w-0 flex-1 rounded-[18px] border-[5px] border-[#4b493d] bg-[#193f32] shadow-[0_1px_0_#fff5d6,inset_0_0_18px_#041a13]">
              <div className="relative overflow-hidden rounded-xl px-3 pb-3 pt-2">
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 bg-[repeating-linear-gradient(0deg,transparent_0px,transparent_3px,#041a1320_3px,#041a1320_4px)]" />
                <div className="mb-2 flex items-center justify-between text-xs text-[#e0e8bc]"><span>01 · 이벤트</span><span>채널 {cfg.participants.length || 12}</span></div>
                <div className="relative flex items-center justify-center gap-2 py-1">
                  <OriginalImage src={imgWreath} alt="크리스마스 리스 속 춘식이" className="h-14 w-14 shrink-0 object-contain" />
                  <h2 className="min-w-0 text-[20px] leading-relaxed tracking-[-1px] text-[#fff1cd] [text-shadow:2px_2px_0_#11291c]">화이트<br />엘리펀트!</h2>
                </div>
                <p className="relative mb-3 mt-2 text-center text-sm leading-6 text-[#fff1de]">올해의 선물 교환, 시작합니다.</p>
                <div className="relative flex min-h-11 items-center justify-between gap-1 border border-[#a5b58a] bg-[#d9e4b7] px-2 text-sm text-[#273e2b] shadow-[2px_2px_0_#102a20]"><span>자세한 진행 방법 보기</span><Icon kind="arrow" className="h-4 w-4" /></div>
                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                  {Array.from({ length: 6 }, (_, i) => <span key={i} className="absolute text-[#ffe3a0] motion-safe:animate-[twinkle_4.8s_ease-in-out_infinite]" style={{ left: `${8 + i * 17}%`, top: i % 2 ? 38 : 99, animationDelay: `${-i * .67}s` }}><span className="block motion-safe:animate-[star-drift_6s_ease-in-out_infinite]" style={{ animationDelay: `${-i * .8}s` }}><PixelSpark className="h-2 w-2" /></span></span>)}
                </div>
              </div>
            </div>
            <div aria-hidden="true" className="flex w-8 shrink-0 flex-col items-center justify-between py-1">
              <Screw />
              <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#786b54] bg-[linear-gradient(120deg,#eee4ca,#b3a182)] shadow-[1px_2px_0_#7d6c51,inset_1px_1px_0_#fff4da]"><span className="h-4 w-0.5 rotate-45 bg-[#584d3c]" /></div>
              <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#786b54] bg-[#ddceb0] shadow-[1px_2px_0_#7d6c51]"><span className="h-3 w-0.5 -rotate-45 bg-[#584d3c]" /></div>
              <Speaker className="w-6" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#386b41] shadow-[0_0_5px_#6caa56]" />
              <Screw />
            </div>
          </div>
          <div aria-hidden="true" className="flex items-center justify-between px-1 pt-2 text-xs text-[#564c39]"><span>서지실 텔레비전</span><span>● ━━━</span></div>
        </button>

        <section className="relative rounded-[24px] border-2 border-[#192f2a] bg-[linear-gradient(120deg,#527367,#294e42)] p-2.5 shadow-[0_6px_0_#19372d,0_9px_0_#13281f,0_14px_20px_#480e0c66,inset_0_2px_0_#9aaa84]" aria-labelledby="thanks-heading">
          <div className="flex items-center justify-between px-2 pb-2 pt-1 text-xs text-[#fff0c9]"><span>02 · 서지실 호출기</span><div className="flex items-center gap-3"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#f5c663] shadow-[0_0_5px_#f5c663]" /><Speaker className="w-9" /></div></div>
          <div className="relative overflow-hidden rounded-[14px] border-2 border-[#18372b] px-3 pb-5 pt-3" style={paper}>
            <div className="mb-5 border-[3px] border-[#5f6d50] bg-[#dbe3b3] p-3 text-[#30422d] shadow-[inset_2px_3px_0_#a9b58b,0_1px_0_#fffdf1]">
              <div className="mb-2 flex items-center justify-between border-b border-[#7f90685c] pb-2 text-xs"><span>익명 편지 · 수신 대기</span><span aria-hidden="true">▂▄▆ ▰</span></div>
              <div className="flex items-center justify-between gap-2"><h2 id="thanks-heading" className="text-[27px] leading-tight tracking-[-1px]">Thanks to</h2><Icon kind="mail" className="h-6 w-6" /></div>
              <p className="mt-2 text-sm leading-6">올해 고마웠던 마음, 익명으로 남겨요.</p>
            </div>
            {success > 0 && <div role="status" className="mb-5 flex items-start gap-2 rounded-sm border border-[#dbafa4] bg-[#f6e0d8] p-3 text-sm leading-relaxed text-[#812d29] motion-safe:animate-[arrive_.3s_ease-out]">
              <Icon kind="check" /><span>편지 {success}통을 익명으로 보관했어요.<br />{available.length ? '다른 동료에게도 마음을 남겨보세요.' : '모든 동료에게 마음을 남겼어요.'}</span>
            </div>}
            <form onSubmit={save} noValidate>
              <fieldset>
                <legend className="mb-3 text-sm font-semibold">받는 사람 <span className="ml-1 font-normal text-[#736751]">여러 명 선택 가능</span></legend>
                <div className="grid grid-cols-3 gap-2">
                  {!cfg.participants.length && <p className="col-span-3 py-3 text-center text-sm leading-6 text-[#736751]" role={loadError ? 'alert' : 'status'}>{loadError || (ready ? '멤버 시트에 이름을 입력해 주세요.' : '동료 명단을 불러오는 중이에요.')}</p>}
                  {cfg.participants.map(name => {
                    const done = sent.includes(name);
                    const active = done || selected.includes(name);
                    return <button key={name} type="button" disabled={done || !cfg.open} aria-label={done ? `${name}, 이미 편지를 남김` : name} aria-pressed={active} onClick={() => { setSelected(active ? selected.filter(v => v !== name) : [...selected, name]); setError(''); setSuccess(0); }} className={`flex min-h-12 items-center justify-center gap-1 rounded-[7px] border font-pixel text-sm transition-all focus-visible:ring-2 focus-visible:ring-[#47633c] active:translate-y-0.5 disabled:cursor-not-allowed ${active ? 'translate-y-0.5 border-[#2c452e] bg-[#47633c] font-semibold text-[#fff5d9] shadow-[inset_0_2px_0_#273b24]' : 'border-[#9d957e] bg-[linear-gradient(#fffdf3,#e8dfc9)] text-[#554832] shadow-[0_3px_0_#aea38b,inset_0_1px_0_white] hover:border-[#47633c]'}`}>{active && <Icon kind="check" className="h-3.5 w-3.5" />}{name}</button>;
                  })}
                </div>
              </fieldset>
              <div className="mb-2 mt-5 flex items-center justify-between">
                <label htmlFor="letter" className="text-sm font-semibold">전하고 싶은 말</label>
              </div>
              <div className="relative border-2 border-[#cabc9d] bg-[#fffefa] shadow-[inset_2px_2px_0_#efe8d8] focus-within:ring-2 focus-within:ring-[#47633c]">
                <textarea id="letter" disabled={!canWrite} aria-describedby={error ? 'letter-error letter-count' : 'letter-count'} aria-invalid={!!error} maxLength={cfg.msgMax} value={message} onChange={event => { setMessage(event.target.value); setError(''); setSuccess(0); }} placeholder={!cfg.open ? '편지 접수를 마감했어요.' : available.length || !ready ? '덕분에 따뜻했던 순간을 적어주세요.' : '모든 동료에게 마음을 남겼어요.'} className="block min-h-[126px] w-full resize-y bg-transparent px-3 py-3 text-base leading-7 outline-none placeholder:text-[#817865] disabled:cursor-not-allowed" />
                <div id="letter-count" className="px-3 pb-2 text-right text-xs tabular-nums text-[#766b56]">{message.length} / {cfg.msgMax}자</div>
              </div>
              {error && <p id="letter-error" role="alert" className="mt-2 text-sm text-[#a22c2c]">{error}</p>}
              <button type="submit" disabled={!canWrite || sending} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 border-2 border-[#583222] bg-[#f2cd6c] px-3 py-3 text-base font-bold text-[#552219] shadow-[3px_3px_0_#583222,inset_2px_2px_0_#fff0b0] transition-transform focus-visible:ring-2 focus-visible:ring-[#891715] focus-visible:ring-offset-2 active:translate-y-0.5 disabled:cursor-not-allowed">
                <Icon kind={ready && cfg.open && !available.length ? 'check' : 'mail'} />{!cfg.open ? '편지 접수를 마감했어요' : sending ? '보관하는 중…' : ready && !available.length ? '모두에게 마음을 남겼어요' : selected.length ? `${selected.length}명에게 따수운 마음 남기기` : '따수운 마음 남기기'}
              </button>
              <p className="mt-3 text-center text-xs leading-5 text-[#746753]">익명으로 보관되며 누가 썼는지는 기록되지 않아요.<br />편지를 남긴 동료는 선택된 상태로 남으며 다시 고를 수 없어요.</p>
            </form>
            <div className="mt-5 flex items-center justify-center gap-2 border-t border-[#d9cfb8] pt-4 text-sm text-[#615b49]"><Icon kind="lock" className="h-4 w-4" /><span>모인 마음 <strong className="text-[#8b2d32]">{cfg.total}통</strong></span></div>
          </div>
        </section>
      </> : <section className="relative border-2 border-[#503322] px-5 pb-7 pt-6 shadow-[4px_5px_0_#541a13]" style={paper}>
        <span className="text-xs font-semibold tracking-[.2em] text-[#8b2d32]">이벤트 진행 방법</span>
        <h2 className="mt-2 font-display text-[29px] font-bold tracking-[-1.5px]">화이트 엘리펀트!</h2>
        <p className="mb-6 mt-2 text-sm leading-6 text-[#6c604c]">포장한 선물 하나를 준비해 주세요.<br />선물은 {cfg.maxPrice.toLocaleString('ko-KR')}원 이하로 맞춰요.</p>
        <h3 className="mb-4 border-b border-[#d0c4a8] pb-3 font-display text-xl font-bold">이렇게 진행해요</h3>
        <ol className="space-y-5">{cfg.steps.map((step, index) => <li key={step} className="flex items-start gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#234c3a] text-sm text-[#fff6df]">{index + 1}</span><p className="pt-0.5 text-sm leading-6">{step}</p></li>)}</ol>
        <div className="mt-7 border-t-4 border-[#8b2d32] bg-[#ece5d3] p-4">
          <h3 className="mb-3 font-display text-xl font-bold">꼭 기억해 주세요</h3>
          <ul className="space-y-3">{cfg.rules.map(rule => <li key={rule} className="flex gap-2 text-sm leading-6"><span className="text-[#8b2d32]">·</span>{rule}</li>)}</ul>
        </div>
        <button onClick={() => navigate('home')} className="mt-6 min-h-12 w-full rounded-sm bg-[#234c3a] text-sm font-semibold text-[#fff6df] focus-visible:ring-2 focus-visible:ring-[#a68447] active:scale-[.98]">편지 쓰러 돌아가기</button>
      </section>}
    </main>
    {showSuccess && <SuccessPopup onClose={() => setShowSuccess(false)} />}
  </div>;
}

/* ---------- 받은 편지함: 개인 주소(#k=토큰)로 들어온 사람에게 자기 편지만 보여 준다 ---------- */
type InboxResult = { ok: boolean; error?: string; name?: string; open?: boolean; letters?: string[] };
function inboxToken(): string {
  const match = window.location.hash.match(/[#&]k=([A-Za-z0-9]{8,64})/);
  return match ? match[1] : '';
}
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });
}
// 글자 단위로 줄을 나눈다(한글은 띄어쓰기 없이도 줄바꿈되어야 한다).
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const ch of Array.from(paragraph)) {
      // 마침표나 쉼표가 줄 맨 앞에 오지 않도록, 닫는 문장부호는 앞 줄 끝에 붙인다.
      if (line && ctx.measureText(line + ch).width > maxWidth && !'.,!?…~)]}'.includes(ch)) { lines.push(line); line = ch === ' ' ? '' : ch; }
      else line += ch;
    }
    lines.push(line);
  }
  return lines;
}
// 받은 편지 전체를 세로로 긴 PNG 한 장으로 그린다.
async function buildLetterImage(name: string, letters: string[], heading: string): Promise<Blob> {
  const FONT = "Galmuri11, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
  try { await Promise.all([document.fonts.load(`400 34px Galmuri11`, name + letters.join('')), document.fonts.load(`700 34px Galmuri11`, name + heading)]); } catch { /* 기본 글꼴로 그린다 */ }
  const [wreath, santa] = await Promise.all([loadImage(imgWreath), loadImage(imgSanta)]);
  const W = 1080, PAD = 64, CASE = 26, LCD_PAD = 36, TOP = 54, FOOT = 58, BTN = 58, GAP = 40, BODY = 34, LINE = 54;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = `400 ${BODY}px ${FONT}`;
  const blocks = letters.map(text => wrapText(probe, text, W - PAD * 2 - CASE * 2 - LCD_PAD * 2));
  const heights = blocks.map(lines => CASE + TOP + LCD_PAD + lines.length * LINE + FOOT + BTN + CASE);
  const HEADER = 430, FOOTER = 230;
  const H = HEADER + heights.reduce((sum, h) => sum + h + GAP, 0) + FOOTER;
  // 휴대폰 브라우저의 canvas 크기 한도를 넘지 않도록 필요하면 축소한다.
  const scale = Math.min(1, 16000 / H, Math.sqrt(15000000 / (W * H)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#891715'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#edb65a40';
  for (let y = 8; y < H; y += 16) for (let x = 8; x < W; x += 16) ctx.fillRect(x, y, 2, 2);
  ctx.textBaseline = 'top';
  ctx.drawImage(wreath, PAD, 56, 150, 150 * wreath.height / wreath.width);
  ctx.fillStyle = '#ffe0a0'; ctx.font = `400 30px ${FONT}`; ctx.fillText(heading, PAD + 180, 78);
  ctx.fillStyle = '#5b1713'; ctx.font = `700 76px ${FONT}`; ctx.fillText('Thanks to', PAD + 184, 124);
  ctx.fillStyle = '#fff1cf'; ctx.fillText('Thanks to', PAD + 180, 120);
  ctx.fillStyle = '#fff1cf'; ctx.font = `700 44px ${FONT}`; ctx.fillText(`${name}님에게`, PAD, 262);
  ctx.font = `400 36px ${FONT}`; ctx.fillText(`따수운 마음 ${letters.length}통이 도착했어요.`, PAD, 330);
  let y = HEADER;
  const two = (n: number) => String(n).padStart(2, '0');
  blocks.forEach((lines, index) => {
    const h = heights[index], w = W - PAD * 2;
    // 본체
    ctx.fillStyle = '#19372d'; ctx.fillRect(PAD + 8, y + 10, w, h);
    ctx.fillStyle = '#192f2a'; ctx.fillRect(PAD, y, w, h);
    ctx.fillStyle = '#294e42'; ctx.fillRect(PAD + 4, y + 4, w - 8, h - 8);
    // 위쪽 표시줄
    ctx.fillStyle = '#e0e8bc'; ctx.font = `400 24px ${FONT}`;
    ctx.textAlign = 'left'; ctx.fillText('▂▄▆', PAD + CASE + 4, y + CASE + 4);
    ctx.textAlign = 'center'; ctx.fillText(`수신 ${two(index + 1)} / ${two(letters.length)}`, W / 2, y + CASE + 4);
    ctx.textAlign = 'right'; ctx.fillText('▰▰▱', W - PAD - CASE - 4, y + CASE + 4);
    ctx.textAlign = 'left';
    // 액정
    const lx = PAD + CASE, ly = y + CASE + TOP, lw = w - CASE * 2, lh = LCD_PAD + lines.length * LINE + FOOT;
    ctx.fillStyle = '#172b25'; ctx.fillRect(lx, ly, lw, lh);
    ctx.fillStyle = '#dbe3b3'; ctx.fillRect(lx + 4, ly + 4, lw - 8, lh - 8);
    ctx.fillStyle = '#b7c18f'; ctx.fillRect(lx + 4, ly + 4, lw - 8, 6);
    ctx.fillStyle = '#30422d'; ctx.font = `400 ${BODY}px ${FONT}`;
    lines.forEach((line, i) => ctx.fillText(line, lx + LCD_PAD, ly + LCD_PAD + i * LINE + (LINE - BODY) / 2 - 6));
    const fy = ly + LCD_PAD + lines.length * LINE;
    ctx.fillStyle = '#8b9a6b'; for (let x = lx + LCD_PAD; x < lx + lw - LCD_PAD; x += 14) ctx.fillRect(x, fy, 8, 2);
    ctx.fillStyle = '#5a6b4a'; ctx.font = `400 24px ${FONT}`;
    ctx.fillText('1004', lx + LCD_PAD, fy + 14);
    ctx.textAlign = 'right'; ctx.fillText('END ■', lx + lw - LCD_PAD, fy + 14); ctx.textAlign = 'left';
    // 아래쪽 스피커와 버튼
    const by = ly + lh + 22;
    ctx.fillStyle = '#14271f'; for (let i = 0; i < 5; i++) ctx.fillRect(lx + 6 + i * 16, by + 8, 8, 8);
    ['#8b2d32', '#e7c561', '#cdd6a8'].forEach((color, i) => {
      const bx = lx + lw - 6 - (3 - i) * 74 + 10;
      ctx.fillStyle = '#14271f'; ctx.fillRect(bx - 2, by - 2, 62, 28);
      ctx.fillStyle = color; ctx.fillRect(bx, by, 58, 22);
    });
    y += h + GAP;
  });
  ctx.drawImage(santa, W - PAD - 150, y + 10, 150, 150 * santa.height / santa.width);
  ctx.fillStyle = '#ffe0a0'; ctx.font = `400 30px ${FONT}`; ctx.fillText('올 한 해도 고마웠어요.', PAD, y + 62);
  ctx.fillStyle = '#fff1cf'; ctx.font = `700 34px ${FONT}`; ctx.fillText(heading, PAD, y + 108);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('이미지를 만들지 못했어요.')), 'image/png'));
}

function InboxApp({ token }: { token: string }) {
  const base = BOOT ?? DEFAULTS;
  const heading = `${base.year} ${base.title}`;
  const [data, setData] = useState<InboxResult | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState('');
  const [saveNote, setSaveNote] = useState('');
  useEffect(() => {
    let alive = true;
    api<InboxResult>('inbox', { k: token }).then(result => {
      if (!alive) return;
      if (!result.ok) setProblem(result.error || '편지를 불러오지 못했어요.'); else setData(result);
    }).catch(() => { if (alive) setProblem('연결이 원활하지 않아요. 잠시 후 다시 열어 주세요.'); });
    return () => { alive = false; };
  }, [token]);
  const letters = data?.letters ?? [];
  async function saveImage() {
    if (saving || !data?.name || !letters.length) return;
    setSaving(true); setSaveNote('');
    try {
      const blob = await buildLetterImage(data.name, letters, heading);
      const file = new File([blob], `thanks-to-${data.name}.png`, { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      setPreview(old => { if (old) URL.revokeObjectURL(old); return url; });
      const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
      let shared = false;
      if (nav.canShare?.({ files: [file] }) && /Android|iPhone|iPad|iPod/i.test(nav.userAgent)) {
        try { await nav.share({ files: [file] }); shared = true; } catch { /* 공유 창을 닫은 경우: 아래 미리보기로 저장할 수 있다 */ }
      }
      if (!shared) { const link = document.createElement('a'); link.href = url; link.download = file.name; document.body.appendChild(link); link.click(); link.remove(); }
      setSaveNote('이미지를 만들었어요. 저장되지 않았다면 아래 이미지를 길게 눌러 저장해 주세요.');
    } catch { setSaveNote('이미지를 만들지 못했어요. 다시 눌러 주세요.'); }
    finally { setSaving(false); }
  }
  return <div className="relative min-h-dvh overflow-x-hidden bg-[#891715] bg-[radial-gradient(#edb65a30_1px,transparent_1px)] bg-size-[8px_8px] font-sans text-[#3f3929] selection:bg-[#f2cd64] md:h-full md:min-h-0 md:overflow-y-auto md:overscroll-contain md:[scrollbar-width:none] md:[&::-webkit-scrollbar]:hidden">
    <main className="relative mx-auto min-h-dvh w-full max-w-[480px] px-5 pb-[max(28px,env(safe-area-inset-bottom))] pt-[max(44px,calc(env(safe-area-inset-top)+12px))] motion-safe:animate-[arrive_.4s_ease-out] md:min-h-full md:pt-14">
      <Decorations />
      <header className="relative mb-5 grid grid-cols-[44px_1fr_44px] items-center gap-2">
        <OriginalImage src={imgWreath} alt="리스 속 춘식이" className="h-11 w-11 object-contain" />
        <h1 className="min-w-0 text-center font-display text-[22px] leading-relaxed tracking-[-1px] text-[#fff1cf] [text-shadow:2px_2px_0_#5b1713]"><span className="mr-2 text-sm text-[#ffe0a0]">{base.year}</span>{base.title}</h1>
        <span aria-hidden="true" className="h-11 w-11" />
      </header>
      <section className="relative border-2 border-[#192f2a] bg-[#294e42] p-3 shadow-[4px_5px_0_#19372d]">
        <div className="mb-2 flex items-center justify-between font-pixel text-xs text-[#e0e8bc]"><span>서지실 호출기</span><span>익명 편지 · 수신 완료</span></div>
        <div className="border-2 border-[#172b25] bg-[#dbe3b3] px-4 py-4 text-[#30422d]">
          <h2 className="font-display text-3xl">Thanks to</h2>
          {!data && !problem && <p className="mt-2 font-pixel text-sm leading-6" role="status">편지함을 여는 중이에요.</p>}
          {problem && <p className="mt-2 font-pixel text-sm leading-6" role="alert">{problem}</p>}
          {data && <p className="mt-2 font-pixel text-sm leading-6"><strong className="text-[#8b2d32]">{data.name}</strong>님에게 {data.open === false ? '온 편지를 포장하고 있어요. 조금만 기다려 주세요.' : letters.length ? `따수운 마음 ${letters.length}통이 도착했어요.` : '아직 도착한 편지가 없어요.'}</p>}
        </div>
      </section>
      {letters.length > 0 && <>
        <ol className="relative mt-5 flex flex-col gap-4">
          {letters.map((text, index) => <li key={index} className="rounded-[10px] border-2 border-[#192f2a] bg-[#294e42] p-2.5 shadow-[4px_5px_0_#19372d]">
            <div className="mb-1.5 flex items-center justify-between px-1 font-pixel text-[11px] text-[#e0e8bc]"><span aria-hidden="true">▂▄▆</span><span>수신 {String(index + 1).padStart(2, '0')} / {String(letters.length).padStart(2, '0')}</span><span aria-hidden="true">▰▰▱</span></div>
            <div className="border-2 border-[#172b25] bg-[#dbe3b3] px-3.5 pb-2 pt-3 text-[#30422d] shadow-[inset_0_3px_0_#b7c18f]">
              <p className="whitespace-pre-wrap break-words font-pixel text-[15px] leading-7">{text}</p>
              <div className="mt-2 flex items-center justify-between border-t border-dashed border-[#8b9a6b] pt-1.5 font-pixel text-[11px] text-[#5a6b4a]" aria-hidden="true"><span>1004</span><span>END ■</span></div>
            </div>
            <div className="mt-2 flex items-center justify-between px-1" aria-hidden="true">
              <span className="flex gap-1">{[0, 1, 2, 3, 4].map(i => <span key={i} className="h-1 w-1 rounded-full bg-[#14271f]" />)}</span>
              <span className="flex items-center gap-1.5"><span className="h-3 w-6 rounded-full border border-[#14271f] bg-[#8b2d32] shadow-[0_1px_0_#14271f]" /><span className="h-3 w-6 rounded-full border border-[#14271f] bg-[#e7c561] shadow-[0_1px_0_#14271f]" /><span className="h-3 w-6 rounded-full border border-[#14271f] bg-[#cdd6a8] shadow-[0_1px_0_#14271f]" /></span>
            </div>
          </li>)}
        </ol>
        <button type="button" onClick={saveImage} disabled={saving} className="relative mt-6 flex min-h-12 w-full items-center justify-center gap-2 border-2 border-[#583222] bg-[#f2cd6c] px-4 py-3 font-semibold text-[#552219] shadow-[3px_4px_0_#583222] focus-visible:ring-2 focus-visible:ring-white active:translate-y-0.5 disabled:opacity-60"><Icon kind="mail" />{saving ? '이미지를 만드는 중…' : '받은 편지를 이미지로 저장'}</button>
        {saveNote && <p className="relative mt-3 text-center font-pixel text-xs leading-5 text-[#fff1df]" role="status">{saveNote}</p>}
        {preview && <img src={preview} alt={`${data?.name ?? ''}님이 받은 편지 모음 이미지`} className="relative mt-3 w-full border-2 border-[#f2cd79]" />}
      </>}
      <p className="relative mt-6 text-center font-pixel text-xs leading-5 text-[#fff1dfcc]">이 주소는 본인만 볼 수 있는 편지함이에요.<br />다른 사람에게 공유하지 말아 주세요.</p>
    </main>
  </div>;
}

function App() {
  const token = inboxToken();
  return <div className="relative min-h-dvh overflow-x-hidden md:flex md:items-center md:justify-center md:px-8 md:py-8" style={tartan}>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(ellipse_at_50%_30%,#fff1c514,transparent_60%),linear-gradient(#071e1720,#071e1780)] md:block" />
    <div className="relative w-full md:h-[min(860px,calc(100dvh-64px))] md:w-[414px] md:shrink-0 md:rounded-[56px] md:border-[9px] md:border-[#171719] md:bg-[#171719] md:shadow-[0_0_0_2px_#8e8b80,0_0_0_4px_#333436,0_35px_75px_-10px_#000b,12px_10px_25px_#0005,inset_0_0_0_1px_#555]">
      <div aria-hidden="true" className="pointer-events-none absolute -left-[13px] top-28 hidden h-8 w-1 rounded-l-sm bg-[#6d6d69] md:block" />
      <div aria-hidden="true" className="pointer-events-none absolute -left-[13px] top-40 hidden h-14 w-1 rounded-l-sm bg-[#6d6d69] md:block" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-[13px] top-40 hidden h-20 w-1 rounded-r-sm bg-[#6d6d69] md:block" />
      <div className="relative w-full md:h-full md:overflow-hidden md:rounded-[46px] md:bg-[#891715] md:[isolation:isolate]">
        {token ? <InboxApp token={token} /> : <PartyApp />}
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-3 z-40 hidden h-7 w-[108px] -translate-x-1/2 items-center justify-end rounded-full border border-[#252527] bg-[#09090b] pr-2.5 shadow-[0_1px_1px_#0005] md:flex"><span className="h-2.5 w-2.5 rounded-full border border-[#20243a] bg-[radial-gradient(circle_at_35%_35%,#304570,#101321_65%)]" /></div>
        <div aria-hidden="true" className="pointer-events-none absolute bottom-2 left-1/2 z-40 hidden h-1 w-28 -translate-x-1/2 rounded-full bg-[#fff8df] shadow-[0_0_2px_#0009] md:block" />
      </div>
    </div>
  </div>;
}

export default App;
