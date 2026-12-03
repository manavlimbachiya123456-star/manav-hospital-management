import { useCallback, useEffect, useRef, useState } from 'react';

// Loads data from the API. `every` (ms) refreshes quietly in the background (live queues, dashboards).
export default function useLoad(fn, deps = [], every = 0) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback((quiet) => {
    if (!quiet) setState((s) => ({ ...s, loading: true, error: '' }));
    return fnRef.current()
      .then((data) => setState({ data, loading: false, error: '' }))
      .catch((e) => setState((s) => ({ data: quiet ? s.data : null, loading: false, error: e.message })));
  }, []);

  useEffect(() => {
    run(false);
    if (!every) return undefined;
    const t = setInterval(() => run(true), every);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { ...state, reload: () => run(true), setData: (data) => setState((s) => ({ ...s, data })) };
}
