import React, { useEffect, useState } from 'react';

interface Point {
  x: number;
  y: number;
}

export const SnipApp: React.FC = () => {
  const [background, setBackground] = useState<string | null>(null);
  const [start, setStart] = useState<Point | null>(null);
  const [current, setCurrent] = useState<Point | null>(null);

  useEffect(() => {
    void window.ninjaApi.screen.getSnipBackground().then(setBackground);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void window.ninjaApi.screen.cancelSnip();
      } else if (e.key === 'Enter') {
        void window.ninjaApi.screen.completeSnip(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const rect =
    start && current
      ? {
          x: Math.min(start.x, current.x),
          y: Math.min(start.y, current.y),
          width: Math.abs(current.x - start.x),
          height: Math.abs(current.y - start.y),
        }
      : null;

  const handleMouseUp = () => {
    if (!rect || rect.width < 12 || rect.height < 12) {
      setStart(null);
      setCurrent(null);
      return;
    }
    void window.ninjaApi.screen.completeSnip({
      ...rect,
      devicePixelRatio: window.devicePixelRatio || 1,
    });
  };

  return (
    <div
      className="ninja-snip-canvas relative h-screen w-screen cursor-crosshair overflow-hidden select-none bg-black/40"
      style={
        background
          ? { backgroundImage: `url(${background})`, backgroundSize: '100% 100%' }
          : undefined
      }
      onMouseDown={(e) => {
        setStart({ x: e.clientX, y: e.clientY });
        setCurrent({ x: e.clientX, y: e.clientY });
      }}
      onMouseMove={(e) => {
        if (start) setCurrent({ x: e.clientX, y: e.clientY });
      }}
      onMouseUp={handleMouseUp}
    >
      <div className="pointer-events-none absolute inset-0 bg-black/45" />

      <div className="pointer-events-none fixed left-1/2 top-5 -translate-x-1/2 rounded-lg border border-white/15 bg-[#111214]/95 px-3 py-1.5 text-xs text-zinc-200">
        Drag to select region · <kbd className="kbd-cap">Enter</kbd> full screen ·{' '}
        <kbd className="kbd-cap">Esc</kbd> cancel
      </div>

      {rect && (
        <div
          className="pointer-events-none absolute border border-zinc-100 bg-white/10"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
          }}
        >
          <span className="absolute -top-6 left-0 rounded bg-[#111214] px-1.5 py-0.5 font-mono text-[11px] text-zinc-200 tabular-nums">
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}
    </div>
  );
};
