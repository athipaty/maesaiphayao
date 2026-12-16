import { useEffect, useState } from 'react'

// Mourning splash: the condolence image already carries all the text
// (องค์การบริหารส่วนตำบลแม่ใส น้อมถวายความอาลัย …), so the card is just the
// image in a black-and-white frame plus the enter button.
const SPLASH_IMAGE = '/splash-queen-sirikit-mourning.jpg'
const SPLASH_ALT =
  'องค์การบริหารส่วนตำบลแม่ใส น้อมถวายความอาลัย สถิตในดวงใจพสกนิกรชาวไทย ตราบนิจนิรันดร์'

export default function SplashPage({ onEnter }) {
  const [anim, setAnim] = useState('hidden') // hidden → entering → visible → leaving

  useEffect(() => {
    const t1 = setTimeout(() => setAnim('entering'), 30)
    const t2 = setTimeout(() => setAnim('visible'),  730)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [])

  function handleEnter() {
    setAnim('leaving')
    setTimeout(onEnter, 450)
  }

  const backdropOpacity = anim === 'entering' || anim === 'visible' ? 0.85 : 0

  const cardAnimation =
    anim === 'entering' ? 'sliceDown 0.65s cubic-bezier(0.16,1,0.3,1) forwards' :
    anim === 'leaving'  ? 'sliceUp   0.4s ease-in              forwards' : 'none'

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: `rgba(10,10,10,${backdropOpacity})`,
      backdropFilter: anim === 'hidden' || anim === 'leaving' ? 'blur(0px)' : 'blur(6px)',
      transition: 'background 0.6s ease, backdrop-filter 0.6s ease',
      fontFamily: "'Sarabun', sans-serif",
      pointerEvents: anim === 'hidden' ? 'none' : 'auto',
    }}>
      <style>{`
        @keyframes sliceDown {
          0%   { clip-path: inset(0 0 100% 0); transform: translateY(-24px) scale(0.97); opacity: 0.4; }
          60%  { opacity: 1; }
          100% { clip-path: inset(0 0 0%   0); transform: translateY(0)     scale(1);    opacity: 1; }
        }
        @keyframes sliceUp {
          0%   { clip-path: inset(0   0 0 0); transform: translateY(0);    opacity: 1; }
          100% { clip-path: inset(100% 0 0 0); transform: translateY(-24px); opacity: 0; }
        }
        .spl-enter-btn { transition: background 0.2s, color 0.2s; }
        .spl-enter-btn:hover { background: #fff; color: #111; }
      `}</style>

      <div style={{
        background: '#111',
        borderRadius: '6px',
        border: '1px solid rgba(255,255,255,0.25)',
        boxShadow: '0 28px 72px rgba(0,0,0,0.75)',
        padding: '10px 10px 16px',
        width: 'min(92vw, 480px)',
        maxHeight: '92vh',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px',
        animation: cardAnimation,
      }}>
        <img
          src={SPLASH_IMAGE}
          alt={SPLASH_ALT}
          style={{
            display: 'block',
            width: '100%', height: 'auto',
            maxHeight: 'calc(92vh - 90px)',
            objectFit: 'contain',
            borderRadius: '3px',
          }}
        />

        <button
          onClick={handleEnter}
          className="spl-enter-btn"
          style={{
            background: 'transparent',
            border: '1px solid rgba(255,255,255,0.6)',
            color: 'rgba(255,255,255,0.9)',
            padding: '9px 28px',
            borderRadius: '3px',
            fontSize: '14px', fontWeight: 600,
            cursor: 'pointer',
            fontFamily: "'Sarabun', sans-serif",
            letterSpacing: '1.5px',
            width: '100%', maxWidth: '230px',
          }}>
          เข้าสู่เว็บไซต์
        </button>
      </div>
    </div>
  )
}
