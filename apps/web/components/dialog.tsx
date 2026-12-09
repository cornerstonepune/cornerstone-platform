"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Card } from "@/components/cards";
import { Icon } from "@/lib/icons";

// The kit's one dialog (ADR 0187): a window over the page, the page kept beneath it. A native <dialog> opened with showModal, so the
// browser keeps focus inside it and Escape closes it. The heading names it; the × (named "Close") and a press on the dimmed page close it
// too. It shuts itself first, then tells its owner (`onClose`), so it is gone at once even when what follows waits on the server. The
// heading and the × stay in view while the body scrolls. `wide`: a large window (about 64rem, up to 90% of the screen's height), the whole
// screen on a phone.
export function Dialog({ open, onClose, title, wide, children }: { open: boolean; onClose: () => void; title: ReactNode; wide?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const head = useId();
  const told = useRef(onClose);
  useEffect(() => {
    told.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const d = box.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const shut = () => {
    if (box.current?.open) box.current.close();
    else told.current();
  };
  return (
    <Card
      as="dialog"
      flush
      ref={box}
      data-block="Dialog"
      data-wide={wide ? "" : undefined}
      aria-labelledby={head}
      className="b-dialog"
      onClose={() => told.current()}
      onCancel={(e) => {
        e.preventDefault();
        shut();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) shut();
      }}
    >
      {open ? (
        <div className="b-dialog-in">
          <div className="b-dialog-head">
            <h2 id={head} className="b-dialog-title">
              {title}
            </h2>
            <button type="button" className="b-dpanel-x" aria-label="Close" onClick={shut} data-dialog-close>
              <Icon name="close" />
            </button>
          </div>
          <div className="b-dialog-body">{children}</div>
        </div>
      ) : null}
    </Card>
  );
}
