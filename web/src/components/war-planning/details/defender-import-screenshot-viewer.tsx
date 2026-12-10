"use client";

/* eslint-disable @next/next/no-img-element -- Local blob URLs keep the original file in the browser. */
import { useCallback, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { TransformComponent, TransformWrapper, type ReactZoomPanPinchContentRef } from "react-zoom-pan-pinch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Props = {
  files: File[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
  onCloseAutoFocus: (event: Event) => void;
};

const keyboardPanOffsets = new Map<string, [number, number]>([
  ["ArrowLeft", [48, 0]], ["ArrowRight", [-48, 0]], ["ArrowUp", [0, 48]], ["ArrowDown", [0, -48]],
]);

function panScreenshot(event: KeyboardEvent<HTMLDivElement>, { instance, setTransform }: ReactZoomPanPinchContentRef) {
  const offset = keyboardPanOffsets.get(event.key);
  const { bounds, transformState: { scale, positionX, positionY } } = instance;
  if (!offset || !bounds || scale <= 1 || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const x = Math.min(bounds.maxPositionX, Math.max(bounds.minPositionX, positionX + offset[0]));
  const y = Math.min(bounds.maxPositionY, Math.max(bounds.minPositionY, positionY + offset[1]));
  setTransform(x, y, scale, 0);
}

export function DefenderImportScreenshotViewer({ files, index, onIndexChange, onCloseAutoFocus }: Props) {
  return (
    <Dialog open={index !== null} onOpenChange={open => { if (!open) onIndexChange(null); }}>
      {index !== null && (
        <DialogContent
          className="ph-no-capture flex max-h-[94dvh] w-[calc(100%-1rem)] max-w-6xl flex-col gap-0 overflow-y-auto rounded-xl border-slate-700 bg-slate-950 p-0 text-slate-100"
          onCloseAutoFocus={onCloseAutoFocus}
          onPointerDownOutside={event => event.preventDefault()}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <Button type="button" variant="ghost" size="sm" className="text-slate-200" onClick={() => onIndexChange(null)}>
              <ArrowLeft aria-hidden="true" /> Back to review
            </Button>
            <div className="flex items-center gap-2">
              <DialogTitle className="text-sm sm:text-base" aria-live="polite">Screenshot {index + 1} of {files.length}</DialogTitle>
              {files.length > 1 && (
                <div className="flex gap-1" role="group" aria-label="Browse screenshots">
                  <Button type="button" variant="outline" size="icon" aria-label="Previous screenshot" disabled={index === 0} onClick={() => onIndexChange(index - 1)}>
                    <ChevronLeft aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="outline" size="icon" aria-label="Next screenshot" disabled={index === files.length - 1} onClick={() => onIndexChange(index + 1)}>
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          </div>
          <ScreenshotCanvas key={index} file={files[index]} />
          <DialogDescription className="px-4 py-2 text-center text-xs text-slate-400">
            Pinch or scroll to zoom. Drag or use arrow keys while focused on the image to pan.
          </DialogDescription>
        </DialogContent>
      )}
    </Dialog>
  );
}

function ScreenshotCanvas({ file }: { file: File }) {
  const [failed, setFailed] = useState(false);

  const attachScreenshot = useCallback((image: HTMLImageElement | null) => {
    if (!image) return;
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <TransformWrapper minScale={1} maxScale={6} centerOnInit wheel={{ step: 0.2 }}>
      {controls => (
        <>
          <div className="flex justify-end gap-1 border-y border-slate-800 px-4 py-1" role="group" aria-label="Screenshot zoom">
            <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" onClick={() => controls.zoomOut()}><ZoomOut aria-hidden="true" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Reset zoom" onClick={() => controls.resetTransform()}><RotateCcw aria-hidden="true" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" onClick={() => controls.zoomIn()}><ZoomIn aria-hidden="true" /></Button>
          </div>
          <TransformComponent
            wrapperStyle={{ width: "100%", height: "56dvh" }}
            wrapperClass="touch-none cursor-grab bg-black active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-400"
            wrapperProps={{
              role: "region",
              "aria-label": "Screenshot viewport. Use arrow keys to pan when zoomed.",
              tabIndex: 0,
              onKeyDown: event => panScreenshot(event, controls),
            }}
            contentClass="!flex min-h-full min-w-full items-center justify-center"
          >
            {failed ? <p className="p-4 text-sm text-slate-300">This screenshot could not be displayed.</p>
              : <img ref={attachScreenshot} alt={file.name} draggable={false} onError={() => setFailed(true)} className="block max-h-[56dvh] w-auto max-w-[min(calc(100vw_-_1rem),72rem)] select-none object-contain" />}
          </TransformComponent>
        </>
      )}
    </TransformWrapper>
  );
}
