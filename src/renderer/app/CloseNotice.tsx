import { useEffect, useRef } from 'react';

/** Shown once, the first time the window is closed during a session. */
export function CloseNotice({ open }: { open: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  const answer = (keep: boolean): void => window.lucid.send({ type: 'close-notice-seen', keep });
  return (
    <dialog ref={dialog} className="notice" onCancel={() => answer(false)}>
      <h2>Your session keeps going</h2>
      <p>Lucid stays in the menu bar. Pause, end or reopen it from there.</p>
      <div className="button-row">
        <button className="button primary" onClick={() => answer(true)}>
          Got it
        </button>
        <button className="button quiet" onClick={() => answer(false)}>
          Keep window open
        </button>
      </div>
    </dialog>
  );
}
