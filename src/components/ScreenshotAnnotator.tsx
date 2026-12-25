import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Grid2X2,
  Highlighter,
  MoveUpRight,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { Portal, Z_ANNOTATOR } from './ui/Portal';

type ToolId = 'arrow' | 'rect' | 'pen' | 'highlighter' | 'text' | 'blur';

interface Point {
  x: number;
  y: number;
}

type AnnotationShape =
  | { id: number; tool: 'arrow'; color: string; size: number; start: Point; end: Point }
  | { id: number; tool: 'rect'; color: string; size: number; start: Point; end: Point }
  | { id: number; tool: 'blur'; color: string; size: number; start: Point; end: Point }
  | { id: number; tool: 'pen'; color: string; size: number; points: Point[] }
  | { id: number; tool: 'highlighter'; color: string; size: number; points: Point[] }
  | { id: number; tool: 'text'; color: string; size: number; pos: Point; text: string };

interface PendingTextInput {
  imgX: number;
  imgY: number;
  clientLeft: number;
  clientTop: number;
  value: string;
}

interface ScreenshotAnnotatorProps {
  imageDataUrl: string;
  onDone: (annotatedDataUrl: string) => void;
  onCancel: () => void;
  onRecapture?: () => void;
}

const COLORS = ['#ff5757', '#ffc533', '#59d499', '#57c1ff', '#f4f5f8'];
const SIZES: Array<{ label: string; value: number; dot: number }> = [
  { label: 'Thin', value: 2, dot: 5 },
  { label: 'Medium', value: 4, dot: 8 },
  { label: 'Thick', value: 7, dot: 12 },
];

const TOOLS: Array<{ id: ToolId; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'arrow', label: 'Arrow', Icon: MoveUpRight },
  { id: 'rect', label: 'Box', Icon: Square },
  { id: 'pen', label: 'Pen', Icon: Pencil },
  { id: 'highlighter', label: 'Highlight', Icon: Highlighter },
  { id: 'text', label: 'Note', Icon: Type },
  { id: 'blur', label: 'Redact', Icon: Grid2X2 },
];

let shapeSeq = 1;

function drawArrow(
  ctx: CanvasRenderingContext2D,
  start: Point,
  end: Point,
  color: string,
  width: number
) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 2) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.max(14, width * 4.4);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = Math.max(4, width * 1.1);

  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x - Math.cos(angle) * (headLen * 0.55), end.y - Math.sin(angle) * (headLen * 0.55));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLen * Math.cos(angle - Math.PI / 6.5),
    end.y - headLen * Math.sin(angle - Math.PI / 6.5)
  );
  ctx.lineTo(
    end.x - headLen * Math.cos(angle + Math.PI / 6.5),
    end.y - headLen * Math.sin(angle + Math.PI / 6.5)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawPixelatedRegion(
  ctx: CanvasRenderingContext2D,
  sourceImage: HTMLImageElement,
  start: Point,
  end: Point
) {
  const x = Math.max(0, Math.min(start.x, end.x));
  const y = Math.max(0, Math.min(start.y, end.y));
  const w = Math.min(sourceImage.naturalWidth - x, Math.abs(end.x - start.x));
  const h = Math.min(sourceImage.naturalHeight - y, Math.abs(end.y - start.y));
  if (w < 6 || h < 6) return;

  const blockSize = Math.max(10, Math.round(Math.min(sourceImage.naturalWidth, sourceImage.naturalHeight) / 68));
  const sampleW = Math.max(1, Math.round(w / blockSize));
  const sampleH = Math.max(1, Math.round(h / blockSize));

  const temp = document.createElement('canvas');
  temp.width = sampleW;
  temp.height = sampleH;
  const tctx = temp.getContext('2d');
  if (!tctx) return;

  tctx.imageSmoothingEnabled = true;
  tctx.drawImage(sourceImage, x, y, w, h, 0, 0, sampleW, sampleH);

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 6);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(temp, 0, 0, sampleW, sampleH, x, y, w, h);
  ctx.fillStyle = 'rgba(10, 12, 16, 0.16)';
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = Math.max(1.5, sourceImage.naturalWidth / 720);
  ctx.setLineDash([6, 4]);
  drawRoundedRect(ctx, x, y, w, h, 6);
  ctx.stroke();
  ctx.restore();
}

function renderShape(
  ctx: CanvasRenderingContext2D,
  shape: AnnotationShape,
  sourceImage: HTMLImageElement,
  scaleFactor: number
) {
  const width = shape.size * scaleFactor;

  if (shape.tool === 'arrow') {
    drawArrow(ctx, shape.start, shape.end, shape.color, width);
    return;
  }

  if (shape.tool === 'rect') {
    const x = Math.min(shape.start.x, shape.end.x);
    const y = Math.min(shape.start.y, shape.end.y);
    const w = Math.abs(shape.end.x - shape.start.x);
    const h = Math.abs(shape.end.y - shape.start.y);
    if (w < 3 || h < 3) return;
    ctx.save();
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = width;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = Math.max(4, width);
    drawRoundedRect(ctx, x, y, w, h, 8 * scaleFactor);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (shape.tool === 'blur') {
    drawPixelatedRegion(ctx, sourceImage, shape.start, shape.end);
    return;
  }

  if (shape.tool === 'pen' || shape.tool === 'highlighter') {
    if (shape.points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = shape.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (shape.tool === 'highlighter') {
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = width * 4.2;
    } else {
      ctx.lineWidth = width;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = Math.max(3, width * 0.9);
    }
    ctx.beginPath();
    ctx.moveTo(shape.points[0].x, shape.points[0].y);
    for (let i = 1; i < shape.points.length; i++) {
      const prev = shape.points[i - 1];
      const curr = shape.points[i];
      const midX = (prev.x + curr.x) / 2;
      const midY = (prev.y + curr.y) / 2;
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    }
    const last = shape.points[shape.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (shape.tool === 'text') {
    const label = shape.text.trim();
    if (!label) return;
    const fontSize = Math.round((13 + shape.size * 2.1) * scaleFactor);
    const padX = Math.round(10 * scaleFactor);
    const padY = Math.round(6 * scaleFactor);

    ctx.save();
    ctx.font = `600 ${fontSize}px "DM Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    const lines = label.split('\n');
    const lineHeight = fontSize * 1.28;
    const maxW = Math.max(...lines.map((line) => ctx.measureText(line).width));
    const boxW = maxW + padX * 2;
    const boxH = lines.length * lineHeight + padY * 2;

    const clampedX = Math.min(Math.max(4, shape.pos.x), sourceImage.naturalWidth - boxW - 4);
    const clampedY = Math.min(Math.max(4, shape.pos.y), sourceImage.naturalHeight - boxH - 4);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 12 * scaleFactor;
    ctx.fillStyle = 'rgba(10, 12, 17, 0.92)';
    drawRoundedRect(ctx, clampedX, clampedY, boxW, boxH, 8 * scaleFactor);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
    drawRoundedRect(ctx, clampedX, clampedY, boxW, boxH, 8 * scaleFactor);
    ctx.stroke();

    ctx.fillStyle = shape.color === '#f4f5f8' ? '#f4f5f8' : '#f8f9fb';
    lines.forEach((line, idx) => {
      ctx.fillText(line, clampedX + padX, clampedY + padY + idx * lineHeight);
    });
    ctx.restore();
  }
}

export function ScreenshotAnnotator({
  imageDataUrl,
  onDone,
  onCancel,
  onRecapture,
}: ScreenshotAnnotatorProps) {
  const [tool, setTool] = useState<ToolId>('arrow');
  const [color, setColor] = useState<string>(COLORS[0]);
  const [size, setSize] = useState<number>(4);
  const [shapes, setShapes] = useState<AnnotationShape[]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationShape[]>([]);
  const [draftShape, setDraftShape] = useState<AnnotationShape | null>(null);
  const [pendingText, setPendingText] = useState<PendingTextInput | null>(null);
  const [imageReady, setImageReady] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const drawingPointerId = useRef<number | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImageReady(true);
    };
    img.src = imageDataUrl;
    return () => {
      setImageReady(false);
    };
  }, [imageDataUrl]);

  useEffect(() => {
    if (pendingText) {
      window.setTimeout(() => textInputRef.current?.focus(), 10);
    }
  }, [pendingText]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;

    if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    const scaleFactor = Math.max(0.9, Math.min(2.2, img.naturalWidth / 1100));
    for (const s of shapes) {
      renderShape(ctx, s, img, scaleFactor);
    }
    if (draftShape) {
      renderShape(ctx, draftShape, img, scaleFactor);
    }
  }, [shapes, draftShape]);

  useEffect(() => {
    if (imageReady) redraw();
  }, [imageReady, redraw]);

  const handleUndo = useCallback(() => {
    setShapes((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setShapes((s) => [...s, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleClear = useCallback(() => {
    setShapes([]);
    setRedoStack([]);
    setDraftShape(null);
    setPendingText(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pendingText) {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setPendingText(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [pendingText, onCancel, handleUndo, handleRedo]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const commitPendingText = useCallback(() => {
    if (!pendingText) return;
    const trimmed = pendingText.value.trim();
    if (trimmed) {
      setShapes((prev) => [
        ...prev,
        {
          id: shapeSeq++,
          tool: 'text',
          color,
          size,
          pos: { x: pendingText.imgX, y: pendingText.imgY },
          text: trimmed,
        },
      ]);
      setRedoStack([]);
    }
    setPendingText(null);
  }, [pendingText, color, size]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageReady) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;

    if (tool === 'text') {
      if (pendingText) {
        commitPendingText();
        return;
      }
      const stageRect = stageRef.current?.getBoundingClientRect();
      const left = stageRect ? e.clientX - stageRect.left : 24;
      const top = stageRect ? e.clientY - stageRect.top : 24;
      setPendingText({
        imgX: pt.x,
        imgY: pt.y,
        clientLeft: Math.min(left, (stageRect?.width ?? 400) - 220),
        clientTop: Math.min(top, (stageRect?.height ?? 300) - 48),
        value: '',
      });
      return;
    }

    drawingPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'pen' || tool === 'highlighter') {
      setDraftShape({
        id: shapeSeq++,
        tool,
        color,
        size,
        points: [pt],
      });
    } else {
      setDraftShape({
        id: shapeSeq++,
        tool,
        color,
        size,
        start: pt,
        end: pt,
      });
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingPointerId.current !== e.pointerId || !draftShape) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;

    if (draftShape.tool === 'pen' || draftShape.tool === 'highlighter') {
      setDraftShape({
        ...draftShape,
        points: [...draftShape.points, pt],
      });
    } else if (draftShape.tool === 'arrow' || draftShape.tool === 'rect' || draftShape.tool === 'blur') {
      setDraftShape({
        ...draftShape,
        end: pt,
      });
    }
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingPointerId.current !== e.pointerId) return;
    drawingPointerId.current = null;
    if (!draftShape) return;

    let valid = false;
    if (draftShape.tool === 'pen' || draftShape.tool === 'highlighter') {
      valid = draftShape.points.length >= 2;
    } else if (draftShape.tool === 'arrow' || draftShape.tool === 'rect' || draftShape.tool === 'blur') {
      valid = Math.hypot(draftShape.end.x - draftShape.start.x, draftShape.end.y - draftShape.start.y) >= 4;
    }

    if (valid) {
      setShapes((prev) => [...prev, draftShape]);
      setRedoStack([]);
    }
    setDraftShape(null);
  };

  const exportCanvas = (mime: 'image/jpeg' | 'image/png', maxWidth = 1600): string | null => {
    const img = imgRef.current;
    if (!img) return null;

    const targetW = Math.min(img.naturalWidth, maxWidth);
    const ratio = targetW / img.naturalWidth;
    const targetH = Math.round(img.naturalHeight * ratio);

    const out = document.createElement('canvas');
    out.width = targetW;
    out.height = targetH;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Draw scaled shapes accurately
    ctx.save();
    ctx.scale(ratio, ratio);
    const baseScale = Math.max(0.9, Math.min(2.2, img.naturalWidth / 1100));
    for (const s of shapes) {
      renderShape(ctx, s, img, baseScale);
    }
    ctx.restore();

    return mime === 'image/png' ? out.toDataURL('image/png') : out.toDataURL('image/jpeg', 0.86);
  };

  const handleDownload = () => {
    const png = exportCanvas('image/png', 2000);
    if (!png) return;
    const a = document.createElement('a');
    a.href = png;
    a.download = `osmosis-feedback-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDone = () => {
    if (pendingText?.value.trim()) {
      const img = imgRef.current;
      if (img) {
        const finalShapes: AnnotationShape[] = [
          ...shapes,
          {
            id: shapeSeq++,
            tool: 'text',
            color,
            size,
            pos: { x: pendingText.imgX, y: pendingText.imgY },
            text: pendingText.value.trim(),
          },
        ];
        const targetW = Math.min(img.naturalWidth, 1600);
        const ratio = targetW / img.naturalWidth;
        const targetH = Math.round(img.naturalHeight * ratio);
        const out = document.createElement('canvas');
        out.width = targetW;
        out.height = targetH;
        const ctx = out.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, targetW, targetH);
          ctx.save();
          ctx.scale(ratio, ratio);
          const baseScale = Math.max(0.9, Math.min(2.2, img.naturalWidth / 1100));
          for (const s of finalShapes) {
            renderShape(ctx, s, img, baseScale);
          }
          ctx.restore();
          onDone(out.toDataURL('image/jpeg', 0.86));
          return;
        }
      }
    }
    const url = exportCanvas('image/jpeg', 1600);
    onDone(url || imageDataUrl);
  };

  return (
    <Portal>
      <div
        className="fixed inset-0 flex flex-col bg-[#050608]/95 backdrop-blur-md"
        style={{ zIndex: Z_ANNOTATOR }}
        data-feedback-ignore="true"
        role="dialog"
        aria-modal="true"
        aria-label="Screenshot annotation studio"
      >
        {/* Top smoked-glass toolbar */}
        <header className="glass-overlay flex flex-wrap items-center justify-between gap-2 border-x-0 border-t-0 px-3 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="flex items-center gap-0.5 rounded-[10px] border border-[var(--glass-line)] bg-black/25 p-1">
              {TOOLS.map(({ id, label, Icon }) => {
                const active = tool === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTool(id);
                      setPendingText(null);
                    }}
                    title={label}
                    aria-label={label}
                    aria-pressed={active}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-white text-[#090b10]'
                        : 'text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="hidden h-5 w-px bg-[var(--glass-line)] sm:block" />

            {/* Color swatches */}
            <div className="flex items-center gap-1 rounded-[10px] border border-[var(--glass-line)] bg-black/25 px-2 py-1.5">
              {COLORS.map((hex) => {
                const active = color === hex;
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className={`h-5 w-5 rounded-full transition-transform ${
                      active ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#12151c]' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>

            {/* Stroke sizes */}
            <div className="hidden items-center gap-1 rounded-[10px] border border-[var(--glass-line)] bg-black/25 px-1.5 py-1 sm:flex">
              {SIZES.map((s) => {
                const active = size === s.value;
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => setSize(s.value)}
                    title={`${s.label} stroke`}
                    aria-label={`${s.label} stroke`}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                      active ? 'bg-white/15' : 'hover:bg-white/8'
                    }`}
                  >
                    <span
                      className="rounded-full bg-white"
                      style={{ width: s.dot, height: s.dot }}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-0.5 rounded-[10px] border border-[var(--glass-line)] bg-black/25 p-1">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!shapes.length}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-white/10 hover:text-white disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!redoStack.length}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-white/10 hover:text-white disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={!shapes.length && !pendingText}
                title="Clear annotations"
                aria-label="Clear annotations"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-white/10 hover:text-[#ff7676] disabled:opacity-35"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {onRecapture && (
              <button
                type="button"
                onClick={onRecapture}
                className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium"
                title="Take a fresh screenshot"
              >
                <Camera className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Re-capture</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium"
              title="Download annotated PNG"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">PNG</span>
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium"
            >
              <X className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cancel</span>
            </button>
            <button
              type="button"
              onClick={handleDone}
              className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Attach</span>
            </button>
          </div>
        </header>

        {/* Canvas workspace */}
        <div className="flex flex-1 items-center justify-center overflow-auto p-4 sm:p-6">
          <div ref={stageRef} className="relative inline-flex max-h-full max-w-full">
            {!imageReady && (
              <div className="flex h-64 w-96 items-center justify-center rounded-xl border border-[var(--glass-line)] bg-white/5 text-sm text-[var(--text-muted)]">
                Loading screenshot...
              </div>
            )}
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              className={`max-h-[calc(100vh-118px)] max-w-[calc(100vw-48px)] touch-none rounded-xl border border-white/15 object-contain shadow-2xl ${
                tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
              } ${imageReady ? 'block' : 'hidden'}`}
            />

            {pendingText && (
              <div
                className="absolute z-10 flex items-center gap-1 rounded-lg border bg-[#0c0e13]/95 p-1 shadow-xl backdrop-blur-md"
                style={{
                  left: Math.max(8, pendingText.clientLeft),
                  top: Math.max(8, pendingText.clientTop),
                  borderColor: color,
                }}
              >
                <input
                  ref={textInputRef}
                  type="text"
                  value={pendingText.value}
                  onChange={(e) => setPendingText({ ...pendingText, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitPendingText();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setPendingText(null);
                    }
                  }}
                  placeholder="Type callout, press Enter..."
                  className="w-52 bg-transparent px-2 py-1 text-xs font-medium text-white outline-none placeholder:text-white/40"
                />
                <button
                  type="button"
                  onClick={commitPendingText}
                  className="rounded bg-white px-2 py-1 text-[11px] font-semibold text-[#0a0c10]"
                >
                  Add
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Subtle bottom hint bar */}
        <footer className="flex items-center justify-center border-t border-white/8 bg-black/40 px-4 py-1.5 text-[11px] text-[var(--text-muted)]">
          <span>
            {tool === 'text'
              ? 'Click anywhere on the screenshot to place a note'
              : tool === 'blur'
              ? 'Drag over sensitive details to pixelate them'
              : 'Drag directly on the screenshot to mark changes · Ctrl/Cmd+Z to undo'}
          </span>
        </footer>
      </div>
    </Portal>
  );
}
