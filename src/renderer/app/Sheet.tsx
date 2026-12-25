import { useEffect, useRef, type ReactNode } from 'react';
import { CloseIcon } from '../shared/icons';

interface SheetProps {
  title: string;
  open: boolean;
  onClose(): void;
  children: ReactNode;
  /** Shown over the sheet, in the window's corner. */
  above?: ReactNode;
}

/** A secondary view. The native dialog traps focus and closes on Escape. */
export function Sheet({ title, open, onClose, children, above }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-label={title}
      onClose={() => {
        // Also fires when the parent closed the sheet to open something else.
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="sheet-body">
        <header className="sheet-header">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        {open && children}
      </div>
      {open && above}
    </dialog>
  );
}
