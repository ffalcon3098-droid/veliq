import React, { useEffect, useRef, useState } from "react";

interface QaCanvasProps {
  imageFile: File | null;
  onExportAnnotated: (blob: Blob, annotationsSummary: string) => void;
}

interface Stroke {
  points: Array<{ x: number; y: number }>;
}

/**
 * Touch- and mouse-friendly HTML5 Canvas annotator for QA Mode screenshots.
 */
export const QaCanvas: React.FC<QaCanvasProps> = ({
  imageFile,
  onExportAnnotated,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const activeStroke = useRef<Stroke | null>(null);
  const [drawing, setDrawing] = useState(false);

  const redraw = (currentStrokes: Stroke[], liveStroke: Stroke | null = null) => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const drawStroke = (s: Stroke) => {
      if (s.points.length < 2) return;
      ctx.strokeStyle = "#f43f5e";
      ctx.lineWidth = Math.max(3, Math.round(canvas.width / 160));
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    };

    for (const s of currentStrokes) drawStroke(s);
    if (liveStroke) drawStroke(liveStroke);
  };

  useEffect(() => {
    if (!imageFile) {
      setStrokes([]);
      imgRef.current = null;
      return;
    }
    let cancelled = false;
    const url = URL.createObjectURL(imageFile);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      const canvas = canvasRef.current;
      if (canvas) {
        const maxW = 1280;
        const scale = img.width > maxW ? maxW / img.width : 1;
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        setStrokes([]);
        redraw([], null);
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
    };
    img.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [imageFile]);

  const toCanvasPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  if (!imageFile) return null;

  return (
    <div className="qa-canvas-wrap">
      <canvas
        ref={canvasRef}
        className="qa-canvas"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrawing(true);
          activeStroke.current = { points: [toCanvasPt(e)] };
        }}
        onPointerMove={(e) => {
          if (!drawing || !activeStroke.current) return;
          activeStroke.current.points.push(toCanvasPt(e));
          redraw(strokes, activeStroke.current);
        }}
        onPointerUp={() => {
          if (!drawing || !activeStroke.current) return;
          setDrawing(false);
          const next = [...strokes, activeStroke.current];
          activeStroke.current = null;
          setStrokes(next);
          redraw(next);
        }}
      />
      <div className="qa-canvas-bar">
        <span className="cmp-muted">
          Draw red marks directly on screenshot ({strokes.length} strokes)
        </span>
        <div className="cmp-row-gap">
          <button
            type="button"
            className="cmp-btn"
            onClick={() => {
              setStrokes([]);
              redraw([]);
            }}
          >
            Clear Marks
          </button>
          <button
            type="button"
            className="cmp-btn cmp-btn-primary"
            onClick={() => {
              const canvas = canvasRef.current;
              if (!canvas) return;
              canvas.toBlob((blob) => {
                if (blob) {
                  onExportAnnotated(
                    blob,
                    JSON.stringify({ strokeCount: strokes.length })
                  );
                }
              }, "image/png");
            }}
          >
            Attach Screenshot
          </button>
        </div>
      </div>
    </div>
  );
};
