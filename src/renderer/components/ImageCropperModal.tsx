import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Check, Crop, Maximize2, X } from 'lucide-react';
import type { SnipCropBounds } from '../../preload';

interface ImageCropperModalProps {
  imageSrc: string;
  onCropComplete: (croppedDataUrl: string) => void;
  onUseFull: () => void;
  onCancel: () => void;
}

interface Point {
  x: number;
  y: number;
}

export const ImageCropperModal: React.FC<ImageCropperModalProps> = ({
  imageSrc,
  onCropComplete,
  onUseFull,
  onCancel,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const [start, setStart] = useState<Point | null>(null);
  const [current, setCurrent] = useState<Point | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
  };

  const getRelativeCoords = (clientX: number, clientY: number): Point | null => {
    if (!imgRef.current) return null;
    const rect = imgRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return { x, y };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const pt = getRelativeCoords(e.clientX, e.clientY);
    if (!pt) return;
    setStart(pt);
    setCurrent(pt);
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !start) return;
    const pt = getRelativeCoords(e.clientX, e.clientY);
    if (pt) setCurrent(pt);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const rect =
    start && current && (Math.abs(current.x - start.x) > 6 || Math.abs(current.y - start.y) > 6)
      ? {
          x: Math.min(start.x, current.x),
          y: Math.min(start.y, current.y),
          width: Math.abs(current.x - start.x),
          height: Math.abs(current.y - start.y),
        }
      : null;

  const performCrop = useCallback(async () => {
    if (!rect || !imgRef.current || !naturalSize) {
      onUseFull();
      return;
    }
    const displayedWidth = imgRef.current.clientWidth || 1;
    const displayedHeight = imgRef.current.clientHeight || 1;
    const scaleX = naturalSize.width / displayedWidth;
    const scaleY = naturalSize.height / displayedHeight;

    const bounds: SnipCropBounds = {
      x: Math.round(rect.x * scaleX),
      y: Math.round(rect.y * scaleY),
      width: Math.round(rect.width * scaleX),
      height: Math.round(rect.height * scaleY),
      devicePixelRatio: 1,
    };

    try {
      const cropped = await window.ninjaApi.screen.cropDataUrl(imageSrc, bounds);
      onCropComplete(cropped);
    } catch {
      // Fallback using HTML5 canvas
      const canvas = document.createElement('canvas');
      canvas.width = bounds.width;
      canvas.height = bounds.height;
      const ctx = canvas.getContext('2d');
      if (ctx && imgRef.current) {
        ctx.drawImage(
          imgRef.current,
          bounds.x,
          bounds.y,
          bounds.width,
          bounds.height,
          0,
          0,
          bounds.width,
          bounds.height,
        );
        onCropComplete(canvas.toDataURL('image/png'));
      } else {
        onUseFull();
      }
    }
  }, [rect, naturalSize, imageSrc, onCropComplete, onUseFull]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (rect && rect.width > 12 && rect.height > 12) {
          void performCrop();
        } else {
          onUseFull();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rect, performCrop, onCancel, onUseFull]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0d0e11]/95 backdrop-blur-xl p-3 text-zinc-100 select-none animate-in fade-in duration-150">
      {/* Top action bar */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/20 text-emerald-400">
            <Crop className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-zinc-200">Stealth Region Snip</div>
            <div className="text-[10px] text-zinc-400">
              Drag on preview to select region · Completely invisible to screen sharing
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {rect && rect.width > 12 && (
            <button
              type="button"
              onClick={() => void performCrop()}
              className="flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 transition-colors shadow-sm cursor-default"
            >
              <Check className="h-3 w-3" />
              <span>Crop &amp; Attach (Enter)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onUseFull}
            className="flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/10 hover:text-white transition-colors cursor-default"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Full Screen</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white transition-colors cursor-default"
            title="Cancel (Esc)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main preview & crop canvas */}
      <div
        ref={containerRef}
        className="relative flex-1 flex items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black/60 cursor-crosshair"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        <div className="relative inline-block max-h-full max-w-full">
          <img
            ref={imgRef}
            src={imageSrc}
            alt="Screen capture preview"
            onLoad={handleImageLoad}
            className="max-h-[calc(100vh-140px)] max-w-full object-contain pointer-events-none rounded shadow"
            draggable={false}
          />

          {/* Dark mask overlay when crop selection is active */}
          {rect && imgRef.current && (
            <>
              {/* Top mask */}
              <div
                className="absolute left-0 top-0 w-full bg-black/50 pointer-events-none"
                style={{ height: rect.y }}
              />
              {/* Bottom mask */}
              <div
                className="absolute left-0 w-full bg-black/50 pointer-events-none"
                style={{
                  top: rect.y + rect.height,
                  bottom: 0,
                }}
              />
              {/* Left mask */}
              <div
                className="absolute left-0 bg-black/50 pointer-events-none"
                style={{
                  top: rect.y,
                  height: rect.height,
                  width: rect.x,
                }}
              />
              {/* Right mask */}
              <div
                className="absolute right-0 bg-black/50 pointer-events-none"
                style={{
                  top: rect.y,
                  height: rect.height,
                  left: rect.x + rect.width,
                }}
              />

              {/* The bright selection box */}
              <div
                className="absolute border-2 border-emerald-400 bg-white/5 pointer-events-none shadow-[0_0_12px_rgba(52,211,153,0.35)]"
                style={{
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                }}
              >
                <div className="absolute -top-6 left-0 flex items-center gap-1 rounded bg-[#111214] px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 tabular-nums shadow">
                  <span>
                    {Math.round(rect.width * ((naturalSize?.width ?? 1) / (imgRef.current?.clientWidth || 1)))} ×{' '}
                    {Math.round(rect.height * ((naturalSize?.height ?? 1) / (imgRef.current?.clientHeight || 1)))} px
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Footer hint */}
      <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-500">
        <span>Click and drag on the preview above to isolate questions, code, or diagrams.</span>
        <span>
          Press <kbd className="font-mono text-zinc-300 bg-white/10 px-1 py-0.5 rounded">Enter</kbd> to confirm ·{' '}
          <kbd className="font-mono text-zinc-300 bg-white/10 px-1 py-0.5 rounded">Esc</kbd> to cancel
        </span>
      </div>
    </div>
  );
};
