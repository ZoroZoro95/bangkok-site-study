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
      <p className="guide-hint" id="guide-hint">The yellow highlight shows where to click.</p>
      {open && <video controls playsInline preload="metadata" aria-label="Bangkok Site Study walkthrough"
        aria-describedby="guide-hint" src={`${assets}control-walkthrough.mp4`} poster={`${assets}control-walkthrough.jpg`} />}
      <details>
        <summary>Read the steps</summary>
        <ol>
          <li>Click <strong>Polygon</strong> in the map toolbar. Click the first corner, then click the remaining corners in order around the boundary. Click the <strong>first corner again</strong> to close it. Use <strong>Select</strong> to edit.</li>
          <li>Click the side of the plot facing the road. Under <strong>Road along this edge</strong>, click <strong>Choose on map</strong>, then click the purple line on the road.</li>
          <li>Enter the right-of-way width across the road, including sidewalks. Select a <strong>Building type</strong>.</li>
          <li>Open <strong>Envelope</strong> to see the buildable space. Use <strong>View → 3D</strong> or choose <strong>Front</strong> to look from the road.</li>
          <li>Compare <strong>Street Slab</strong> and <strong>Stepped Block</strong>. Use <strong>Storeys visible on map</strong> and open each design’s <strong>Concept checks</strong>.</li>
        </ol>
      </details>
    </dialog>
  </>;
}
