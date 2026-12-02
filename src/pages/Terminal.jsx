import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import useDocumentHead from '../lib/useDocumentHead';

/*
  Ledger Terminal tab. The terminal itself is a standalone page in public/terminal-app/
  (its data files are rebuilt daily by terminal/build_data.py in the deploy workflow).
  It is shown here in a same-origin iframe that grows to its content height, so the
  whole page scrolls normally under the site header. Its own #/ route is mirrored in
  the address bar (/terminal#/c/AAPL/overview) so links can be shared.
*/
const BASE = import.meta.env.BASE_URL;

export default function Terminal() {
  useDocumentHead(
    'Ledger Terminal: free company financials from SEC filings | Atrail',
    'Standardised income statements, balance sheets and cash flows for the largest US companies, peer comparison, macro data and one-click copy to Excel. Free, straight from SEC EDGAR.',
  );
  const frame = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const [src] = useState(() => `${BASE}terminal-app/index.html${location.hash || ''}`);
  const [height, setHeight] = useState(900);

  // grow the iframe to the height of the terminal page
  useEffect(() => {
    const f = frame.current;
    if (!f) return undefined;
    let ro;
    const hook = () => {
      const doc = f.contentDocument;
      if (!doc || !doc.body) return;
      const fit = () => setHeight(Math.max(600, doc.documentElement.scrollHeight));
      ro?.disconnect();
      ro = new ResizeObserver(fit);
      ro.observe(doc.body);
      fit();
    };
    f.addEventListener('load', hook);
    hook();
    return () => { f.removeEventListener('load', hook); ro?.disconnect(); };
  }, []);

  // the terminal tells us when it changes page: mirror its route and scroll to the top
  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin !== window.location.origin || !e.data || e.data.lt !== 'route') return;
      const hash = e.data.hash && e.data.hash !== '#/' ? e.data.hash : '';
      if (hash !== window.location.hash && !(hash === '' && !window.location.hash)) {
        navigate({ pathname: '/terminal', hash }, { replace: true });
      }
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [navigate]);

  return (
    <div className="pt-20 sm:pt-24">
      <iframe
        ref={frame}
        src={src}
        title="Company financials"
        allow="clipboard-write"
        className="block w-full border-0 bg-transparent"
        style={{ height }}
        scrolling="no"
      />
    </div>
  );
}
