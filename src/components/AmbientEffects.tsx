import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';

// --- MatrixRain ---
export const MatrixRain: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;

    const fontSize = 14;
    const columns = Math.floor(width / fontSize);
    const drops: number[] = new Array(columns).fill(1);
    const chars = '01';

    const draw = () => {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#0F0';
      ctx.font = `${fontSize}px monospace`;

      for (let i = 0; i < drops.length; i++) {
        const text = chars.charAt(Math.floor(Math.random() * chars.length));
        ctx.fillText(text, i * fontSize, drops[i] * fontSize);
        if (drops[i] * fontSize > height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i]++;
      }
    };

    let lastFrameTime = 0;
    const animate = (time: number) => {
      if (!document.hidden && time - lastFrameTime > 33) {
        draw();
        lastFrameTime = time;
      }
      animationFrameId = requestAnimationFrame(animate);
    };

    let animationFrameId = requestAnimationFrame(animate);

    const handleResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
    };

    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-0 opacity-40" />;
};

// --- GalaxyBackground ---
interface GalaxyBackgroundProps {
  scrollOffset: number;
  isWarping: boolean;
  isBlackHoleActive: boolean;
  isShrinking: boolean;
  accretionIntensity: number;
  supernovaTrigger: number;
  isThinking: boolean;
  isAssistantResponding: boolean;
}

export const GalaxyBackground: React.FC<GalaxyBackgroundProps> = ({
  isWarping,
  supernovaTrigger,
  isThinking,
}) => {
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [mouseVelocity, setMouseVelocity] = useState(0);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const [shootingStars, setShootingStars] = useState<{ id: number; left: string; top: string; delay: string }[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<{ x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string }[]>([]);

  const stars = useMemo(() => {
    return [...Array(100)].map((_, i) => ({
      id: i,
      left: Math.random() * 100,
      top: Math.random() * 100,
      size: Math.random() * 3 + 1,
      duration: Math.random() * 2 + 1,
      delay: Math.random() * 5,
      depth: Math.random() * 0.5 + 0.1,
      brightness: Math.random() * 0.7 + 0.3,
    }));
  }, []);

  useEffect(() => {
    let lastTime = Date.now();
    let animationFrameId: number;
    let mouseRafId: number | null = null;
    let latestMouse = { x: 0, y: 0, velocity: 0 };
    let mouseTimeout: NodeJS.Timeout;

    const handleMouseMove = (e: MouseEvent) => {
      const now = Date.now();
      const dt = now - lastTime;
      const dx = e.clientX - lastMousePos.current.x;
      const dy = e.clientY - lastMousePos.current.y;
      const velocity = dt > 0 ? Math.sqrt(dx * dx + dy * dy) / dt : 0;

      if (Math.random() > 0.3) {
        particlesRef.current.push({
          x: e.clientX,
          y: e.clientY,
          vx: (Math.random() - 0.5) * 2,
          vy: (Math.random() - 0.5) * 2,
          life: 1,
          maxLife: Math.random() * 0.5 + 0.5,
          size: Math.random() * 2 + 1,
          color: Math.random() > 0.5 ? '#a855f7' : '#06b6d4',
        });
      }

      latestMouse = { x: e.clientX, y: e.clientY, velocity };
      lastMousePos.current = { x: e.clientX, y: e.clientY };
      lastTime = now;

      if (mouseRafId === null) {
        mouseRafId = requestAnimationFrame(() => {
          mouseRafId = null;
          setMousePos({ x: latestMouse.x, y: latestMouse.y });
          setMouseVelocity(latestMouse.velocity);
        });
      }

      clearTimeout(mouseTimeout);
      mouseTimeout = setTimeout(() => {
        setMouseVelocity(0);
      }, 100);
    };

    const renderCanvas = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          for (let i = particlesRef.current.length - 1; i >= 0; i--) {
            const p = particlesRef.current[i];
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.02;

            if (p.life <= 0) {
              particlesRef.current.splice(i, 1);
            } else {
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
              ctx.fillStyle = p.color;
              ctx.globalAlpha = p.life / p.maxLife;
              ctx.fill();
            }
          }
          ctx.globalAlpha = 1;
        }
      }
      animationFrameId = requestAnimationFrame(renderCanvas);
    };

    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    handleResize();
    renderCanvas();

    const starInterval = setInterval(() => {
      const chance = isThinking ? 0.9 : 0.4;
      if (Math.random() < chance) {
        const id = Date.now();
        setShootingStars(prev => [...prev.slice(-3), {
          id,
          left: `${Math.random() * 100}%`,
          top: `${Math.random() * 40}%`,
          delay: '0s',
        }]);
      }
    }, isThinking ? 800 : 2500);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', handleResize);
      clearInterval(starInterval);
      clearTimeout(mouseTimeout);
      if (mouseRafId !== null) cancelAnimationFrame(mouseRafId);
      cancelAnimationFrame(animationFrameId);
    };
  }, [isThinking]);

  const nearbyStars = useMemo(() => {
    if (mouseVelocity > 0.8) return [];
    const innerWidth = window.innerWidth;
    const innerHeight = window.innerHeight;

    return stars
      .map(s => {
        const x = (s.left / 100) * innerWidth;
        const y = (s.top / 100) * innerHeight;
        const dx = x - mousePos.x;
        const dy = y - mousePos.y;
        const distSq = dx * dx + dy * dy;
        return { ...s, distSq, x, y };
      })
      .filter(s => s.distSq < 22500)
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, 6);
  }, [mousePos.x, mousePos.y, mouseVelocity, stars]);

  const [isSupernova, setIsSupernova] = useState(false);

  useEffect(() => {
    if (supernovaTrigger > 0) {
      setIsSupernova(true);
      setTimeout(() => setIsSupernova(false), 6000);
    }
  }, [supernovaTrigger]);

  const nebulaColors = isThinking
    ? 'radial-gradient(circle at 20% 30%, rgba(239, 68, 68, 0.2) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(245, 158, 11, 0.2) 0%, transparent 60%)'
    : 'radial-gradient(circle at 20% 30%, rgba(124, 58, 237, 0.15) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(37, 99, 235, 0.15) 0%, transparent 60%)';

  return (
    <div className="fixed inset-0 pointer-events-none z-[-1] overflow-hidden bg-[#010103]">
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none z-10" />
      <div
        className={`nebula ${isThinking ? 'animate-nebula-pulse' : ''}`}
        style={{ background: nebulaColors, transition: 'background 1s ease-in-out' }}
      />
      <div
        className={`absolute inset-0 transition-opacity duration-[5000ms] ease-out pointer-events-none ${isSupernova ? 'opacity-100' : 'opacity-0'}`}
        style={{
          background: 'radial-gradient(circle at center, rgba(139, 92, 246, 0.3) 0%, rgba(124, 58, 237, 0.1) 40%, transparent 80%)',
          zIndex: 5,
        }}
      />
      {stars.map(star => (
        <div
          key={star.id}
          className={`star ${isWarping ? 'star-warp' : ''} ${isSupernova ? 'supernova-star' : ''}`}
          style={{
            left: `${star.left}%`,
            top: `${star.top}%`,
            width: star.size,
            height: star.size,
            opacity: star.brightness,
            transform: isWarping
              ? 'none'
              : `translate(${(mousePos.x - window.innerWidth / 2) * star.depth * 0.1}px, ${(mousePos.y - window.innerHeight / 2) * star.depth * 0.1}px)`,
          }}
        />
      ))}
      {shootingStars.map(star => (
        <div key={star.id} className="shooting-star" style={{ left: star.left, top: star.top }} />
      ))}
      {nearbyStars.length > 1 && nearbyStars.map((s1, i) => {
        const s2 = nearbyStars[i + 1];
        if (!s2) return null;
        const dx = s2.x - s1.x;
        const dy = s2.y - s1.y;
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        return (
          <div
            key={`line-${i}`}
            className="constellation-line"
            style={{
              left: s1.x,
              top: s1.y,
              width: Math.sqrt(dx * dx + dy * dy),
              transform: `rotate(${angle}deg)`,
              opacity: (1 - Math.sqrt(s1.distSq) / 150) * 0.4,
            }}
          />
        );
      })}
      <style>{`
        @keyframes shake {
          0% { transform: translate(1px, 1px) rotate(0deg); }
          10% { transform: translate(-1px, -2px) rotate(-1deg); }
          20% { transform: translate(-3px, 0px) rotate(1deg); }
          30% { transform: translate(3px, 2px) rotate(0deg); }
          40% { transform: translate(1px, -1px) rotate(1deg); }
          50% { transform: translate(-1px, 2px) rotate(-1deg); }
          60% { transform: translate(-3px, 1px) rotate(0deg); }
          70% { transform: translate(3px, 1px) rotate(-1deg); }
          80% { transform: translate(-1px, -1px) rotate(1deg); }
          90% { transform: translate(1px, 2px) rotate(0deg); }
          100% { transform: translate(1px, -2px) rotate(-1deg); }
        }
        @keyframes super-shake {
          0% { transform: translate(0,0) rotate(0deg); }
          25% { transform: translate(-10px, -10px) rotate(-5deg); }
          50% { transform: translate(10px, 10px) rotate(5deg); }
          75% { transform: translate(-10px, 10px) rotate(-5deg); }
          100% { transform: translate(0,0) rotate(0deg); }
        }
        .shake { animation: shake 0.5s; }
        .super-shake { animation: super-shake 0.2s infinite; }
        .white-flash { animation: flash 0.2s ease-out; }
        @keyframes flash { 0% { opacity: 1; } 100% { opacity: 0; } }
        .gravitational-lensing { filter: blur(2px) contrast(1.2); }
        .warp-effect { transform: scale(0.95) skew(2deg, 2deg); }
      `}</style>
    </div>
  );
};

// --- NuclearFallout ---
export type NukeStage = 'idle' | 'countdown' | 'missile' | 'flash' | 'explosion' | 'emp-blackout' | 'aftermath';

interface NuclearFalloutProps {
  stage: NukeStage;
  onComplete?: () => void;
  center?: { x: number; y: number };
}

interface PixelPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  targetRadius: number;
  kind: 'fireball' | 'cap' | 'torus' | 'stem' | 'surge' | 'ember';
  heat: number;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  swirlSign: number;
}

interface PixelTrail {
  x: number;
  y: number;
  size: number;
  life: number;
}

const PIXEL_SIZE = 8;
const snap = (v: number, step = PIXEL_SIZE) => Math.floor(v / step) * step;

const samplePixelColor = (heat: number): string => {
  const h = Math.max(0, Math.min(1, heat));
  if (h > 0.84) return '#ffffff';
  if (h > 0.68) return '#fef08a';
  if (h > 0.50) return '#fb923c';
  if (h > 0.34) return '#ef4444';
  if (h > 0.20) return '#991b1b';
  if (h > 0.10) return '#57534e';
  return '#292524';
};

function drawPixelDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  ditherRatio = 1
) {
  const rBlocks = Math.max(1, Math.round(radius / PIXEL_SIZE));
  const sx = snap(cx);
  const sy = snap(cy);
  ctx.fillStyle = color;

  for (let dy = -rBlocks; dy <= rBlocks; dy++) {
    for (let dx = -rBlocks; dx <= rBlocks; dx++) {
      if (dx * dx + dy * dy <= rBlocks * rBlocks + 0.35) {
        if (ditherRatio < 1 && (Math.abs(dx + dy) % 2 === 1 && ditherRatio < 0.65)) {
          continue;
        }
        ctx.fillRect(sx + dx * PIXEL_SIZE, sy + dy * PIXEL_SIZE, PIXEL_SIZE, PIXEL_SIZE);
      }
    }
  }
}

function drawPixelRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string
) {
  if (radius < PIXEL_SIZE) return;
  const sx = snap(cx);
  const sy = snap(cy);
  const steps = Math.max(24, Math.min(140, Math.floor((2 * Math.PI * radius) / PIXEL_SIZE)));
  ctx.fillStyle = color;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const px = snap(sx + Math.cos(a) * radius);
    const py = snap(sy + Math.sin(a) * radius);
    ctx.fillRect(px, py, PIXEL_SIZE, PIXEL_SIZE);
  }
}

export const NuclearFallout: React.FC<NuclearFalloutProps> = ({ stage, center }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const particlesRef = useRef<PixelPuff[]>([]);
  const trailRef = useRef<PixelTrail[]>([]);
  const rafRef = useRef<number | undefined>(undefined);
  const stageStartRef = useRef<number>(0);
  const explosionStartRef = useRef<number>(0);

  const [viewport, setViewport] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const getAudioCtx = (): AudioContext | null => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const playIncomingSfx = () => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.72);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.004, now + 0.75);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.78);
  };

  const playThermalCrackSfx = () => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1200, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.18);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  };

  const playDetonationSfx = () => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 2.2;
    const sampleLen = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, sampleLen, ctx.sampleRate);
    const out = buf.getChannelData(0);
    let hold = 0;
    const holdSamples = 14;
    for (let i = 0; i < sampleLen; i++) {
      if (i % holdSamples === 0) hold = Math.round((Math.random() * 2 - 1) * 4) / 4;
      out[i] = hold * Math.exp(-i / (ctx.sampleRate * 0.75)) * 0.65;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  };

  const groundX = snap(center?.x ?? viewport.width / 2);
  const groundY = snap(Math.min(viewport.height - 24, Math.max(viewport.height * 0.45, center?.y ?? viewport.height * 0.85)));

  const spawnDetonation = () => {
    const items: PixelPuff[] = [];
    for (let i = 0; i < 8; i++) {
      items.push({
        x: groundX + (Math.random() - 0.5) * 8,
        y: groundY - 12,
        vx: (Math.random() - 0.5) * 0.3,
        vy: -1.6 - Math.random() * 1.0,
        radius: 10,
        targetRadius: 16 + Math.random() * 6,
        kind: 'fireball',
        heat: 1.0,
        life: 0,
        maxLife: 0.7 + Math.random() * 0.35,
        gravity: -0.025,
        drag: 0.95,
        swirlSign: 1,
      });
    }
    for (let i = 0; i < 64; i++) {
      const angle = -Math.PI * (0.05 + Math.random() * 0.9);
      const speed = 3.5 + Math.random() * 11;
      items.push({
        x: groundX + (Math.random() - 0.5) * 24,
        y: groundY - 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: PIXEL_SIZE,
        targetRadius: PIXEL_SIZE,
        kind: 'ember',
        heat: 0.9,
        life: 0,
        maxLife: 1.4 + Math.random() * 1.4,
        gravity: 0.2,
        drag: 0.97,
        swirlSign: 1,
      });
    }
    particlesRef.current = items;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (stage === 'idle') {
      particlesRef.current = [];
      trailRef.current = [];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    canvas.width = viewport.width;
    canvas.height = viewport.height;
    ctx.imageSmoothingEnabled = false;
    stageStartRef.current = performance.now();

    if (stage === 'missile') {
      trailRef.current = [];
      playIncomingSfx();
    } else if (stage === 'flash') {
      playThermalCrackSfx();
    } else if (stage === 'explosion') {
      explosionStartRef.current = performance.now();
      spawnDetonation();
      playDetonationSfx();
    }

    let prevTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - prevTime) / 1000));
      prevTime = now;
      const stageElapsed = (now - stageStartRef.current) / 1000;
      const blastElapsed = explosionStartRef.current > 0 ? (now - explosionStartRef.current) / 1000 : 0;

      ctx.clearRect(0, 0, viewport.width, viewport.height);
      ctx.imageSmoothingEnabled = false;

      if (stage === 'missile') {
        const dur = 0.85;
        const p = Math.min(1, stageElapsed / dur);
        const eased = p * p;
        const startX = snap(Math.min(viewport.width - 64, groundX + viewport.width * 0.24));
        const startY = -32;
        const mx = snap(startX + (groundX - startX) * eased, 4);
        const my = snap(startY + (groundY - startY) * eased, 4);

        if (Math.floor(stageElapsed * 10) % 2 === 0) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(groundX - 24, groundY - 4, 16, 4);
          ctx.fillRect(groundX + 8, groundY - 4, 16, 4);
          ctx.fillRect(groundX - 4, groundY - 24, 4, 16);
          ctx.fillRect(groundX - 4, groundY + 8, 4, 16);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(groundX - 4, groundY - 4, 4, 4);
        }

        trailRef.current.push({ x: snap(mx), y: snap(my), size: PIXEL_SIZE, life: 1 });
        for (const dot of trailRef.current) {
          dot.life -= dt * 1.45;
          if (dot.life <= 0) continue;
          ctx.fillStyle = dot.life > 0.65 ? '#fef08a' : dot.life > 0.35 ? '#fb923c' : '#78716c';
          ctx.fillRect(dot.x - PIXEL_SIZE / 2, dot.y - PIXEL_SIZE / 2, PIXEL_SIZE, PIXEL_SIZE);
        }

        const angle = Math.atan2(groundY - startY, groundX - startX);
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(angle - Math.PI / 2);
        const U = 4;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(-3 * U, -5 * U, 2 * U, 2 * U);
        ctx.fillRect(U, -5 * U, 2 * U, 2 * U);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-2 * U, -4 * U, 4 * U, 5 * U);
        ctx.fillStyle = '#475569';
        ctx.fillRect(-2 * U, -4 * U, U, 5 * U);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(-2 * U, 0, 4 * U, U);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(-2 * U, U, 4 * U, U);
        ctx.fillRect(-U, 2 * U, 2 * U, U);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 3 * U, U, U);
        const flameH = Math.floor(stageElapsed * 24) % 2 === 0 ? 3 * U : 4 * U;
        ctx.fillStyle = '#fb923c';
        ctx.fillRect(-U, -5 * U - flameH, 2 * U, flameH);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-U, -5 * U - Math.floor(flameH / 2), 2 * U, Math.floor(flameH / 2));
        ctx.restore();
      }

      if (stage === 'explosion' || stage === 'emp-blackout' || stage === 'aftermath') {
        const isAftermath = stage === 'aftermath';
        const fadeStep = isAftermath ? Math.max(0, 1 - stageElapsed / 1.8) : 1;
        const riseMax = Math.min(viewport.height * 0.56, 400);
        const riseProgress = 1 - Math.pow(1 - Math.min(1, blastElapsed / 1.5), 2);
        const capCenterY = snap(groundY - 36 - riseProgress * riseMax);

        if (!isAftermath && blastElapsed < 1.9) {
          for (let i = 0; i < 2; i++) {
            const hRatio = Math.random();
            const taper = 1 - 0.38 * Math.sin(hRatio * Math.PI);
            particlesRef.current.push({
              x: groundX,
              y: groundY - hRatio * (groundY - capCenterY),
              vx: 0,
              vy: -1.8 - Math.random() * 1.4,
              radius: 5 * taper,
              targetRadius: 8 * taper,
              kind: 'stem',
              heat: Math.max(0.14, 0.85 - blastElapsed * 0.28 + hRatio * 0.14),
              life: 0,
              maxLife: 1.5 + Math.random() * 0.7,
              gravity: -0.01,
              drag: 0.96,
              swirlSign: 1,
            });
          }

          const capWidth = 38 + riseProgress * 114;
          const capHeight = 18 + riseProgress * 42;
          for (let i = 0; i < 4; i++) {
            const theta = Math.random() * Math.PI * 2;
            const px = groundX + Math.cos(theta) * capWidth * (0.32 + Math.random() * 0.68);
            const domeFlatten = Math.sin(theta) > 0 ? 0.16 : 0.88;
            const py = capCenterY + Math.sin(theta) * capHeight * domeFlatten;
            const isRim = Math.abs(Math.cos(theta)) > 0.65;
            particlesRef.current.push({
              x: px,
              y: py,
              vx: Math.cos(theta) * (isRim ? 0.9 : 0.4),
              vy: -0.45 + Math.sin(theta) * 0.25,
              radius: 10,
              targetRadius: 24 + Math.random() * 14,
              kind: isRim ? 'torus' : 'cap',
              heat: Math.max(0.1, 0.9 - blastElapsed * 0.34 - (isRim ? 0.1 : 0)),
              life: 0,
              maxLife: 1.8 + Math.random() * 0.9,
              gravity: -0.008,
              drag: 0.97,
              swirlSign: Math.cos(theta) >= 0 ? 1 : -1,
            });
          }
        }

        const nextParticles: PixelPuff[] = [];
        for (const pt of particlesRef.current) {
          pt.life += dt;
          if (pt.life >= pt.maxLife) continue;
          const progress = pt.life / pt.maxLife;
          if (pt.kind === 'torus') {
            pt.vx += pt.swirlSign * 0.03;
            pt.vy += progress > 0.45 ? 0.025 : -0.02;
          }
          pt.vx *= Math.pow(pt.drag, dt * 60);
          pt.vy *= Math.pow(pt.drag, dt * 60);
          pt.vy += pt.gravity * dt * 60;
          pt.x += pt.vx * dt * 60;
          pt.y += pt.vy * dt * 60;

          if (pt.kind === 'ember' && pt.y > groundY && pt.vy > 0) {
            pt.y = groundY;
            pt.vy *= -0.35;
            pt.vx *= 0.72;
          }

          pt.radius += (pt.targetRadius - pt.radius) * Math.min(1, dt * 3.5);
          pt.heat = Math.max(0, pt.heat - dt * (pt.kind === 'fireball' ? 0.45 : pt.kind === 'ember' ? 0.38 : 0.28));
          nextParticles.push(pt);
        }
        particlesRef.current = nextParticles;

        for (const pt of nextParticles) {
          if (pt.kind === 'ember') continue;
          const lifeFrac = pt.life / pt.maxLife;
          const dither = Math.min(1, (1 - lifeFrac * 0.55) * fadeStep);
          if (dither <= 0.05) continue;
          drawPixelDisc(ctx, pt.x, pt.y, pt.radius, samplePixelColor(pt.heat), dither);
        }

        for (const pt of nextParticles) {
          if (pt.kind !== 'ember') continue;
          ctx.fillStyle = samplePixelColor(pt.heat);
          ctx.fillRect(snap(pt.x), snap(pt.y), PIXEL_SIZE, PIXEL_SIZE);
        }

        if (blastElapsed < 1.1) {
          const sp = blastElapsed / 1.1;
          const shockR = sp * Math.max(viewport.width, viewport.height) * 0.78;
          drawPixelRing(ctx, groundX, groundY - 8, shockR, sp < 0.35 ? '#ffffff' : '#fef08a');
        }
      }

      rafRef.current = requestAnimationFrame(frame);
    };

    rafRef.current = requestAnimationFrame(frame);
    return () => {
      if (rafRef.current !== undefined) cancelAnimationFrame(rafRef.current);
    };
  }, [stage, viewport, groundX, groundY]);

  return (
    <div
      className={`fixed inset-0 z-[9999] pointer-events-none overflow-hidden transition-opacity duration-300 ${
        stage === 'idle' ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <AnimatePresence>
        {stage === 'flash' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.3, 1, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.32, times: [0, 0.15, 0.35, 0.55, 1] }}
            className="absolute inset-0 bg-[#fef9c3] z-[10002]"
          />
        )}
      </AnimatePresence>

      <motion.div
        animate={
          stage === 'explosion'
            ? {
                x: [0, -8, 8, -8, 8, -4, 4, 0],
                y: [0, 8, -8, 4, -4, 4, -4, 0],
              }
            : { x: 0, y: 0 }
        }
        transition={{ duration: 0.65, ease: 'linear' }}
        className="w-full h-full"
      >
        <canvas ref={canvasRef} className="w-full h-full block pixel-canvas" />
      </motion.div>
    </div>
  );
};
