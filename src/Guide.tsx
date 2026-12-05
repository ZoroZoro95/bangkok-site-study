import { useRef, useState } from 'react';

export default function Guide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const assets = import.meta.env.BASE_URL;

  function openGuide() {
    dialog.current?.showModal();
    setOpen(true);
  }

  return <>
    <button type="button" className="zone guide-trigger" aria-haspopup="dialog" onClick={openGuide}>Guide</button>
    <dialog ref={dialog} className="guide-dialog" aria-labelledby="guide-title" onClose={() => setOpen(false)}>
      <div className="guide-header">
        <h2 id="guide-title">Quick guide</h2>
        <form method="dialog"><button className="zone guide-trigger" autoFocus>Close</button></form>
      </div>
      {open && <video controls playsInline preload="metadata" aria-label="Bangkok Site Study walkthrough"
        src={`${assets}quick-guide.mp4`} poster={`${assets}quick-guide.jpg`} />}
      <details>
        <summary>Read the steps</summary>
        <ol>
          <li>Choose <strong>Polygon</strong>, click each plot corner, then click the first corner again to close it. Use <strong>Select</strong> to edit.</li>
          <li>Choose the road-facing plot edge. Use <strong>Choose on map</strong> to select a purple road line, then enter the right-of-way width and choose a building type.</li>
          <li>Open <strong>Envelope</strong> to see the buildable space. Use <strong>View → 3D</strong> or choose <strong>Front</strong> to look from the road.</li>
          <li>Compare <strong>Street Slab</strong> and <strong>Stepped Block</strong>. Use <strong>Storeys visible on map</strong> and open each design’s <strong>Concept checks</strong>.</li>
        </ol>
      </details>
    </dialog>
  </>;
}
