#!/bin/bash
# Linux only. Requires: xvfb, python3-xlib. Run: xvfb-run -a e2e/native-close.sh src-tauri/target/release/tessera-office
# Launch the app, send WM_DELETE_WINDOW (what clicking X does), report whether it exits.
BIN=$1
$BIN >/dev/null 2>&1 &
PID=$!
sleep 7
python3 - <<'PY'
from Xlib import display, X, protocol
d = display.Display(); root = d.screen().root
def find(w):
    try:
        n = w.get_wm_name()
        if n and 'Tessera' in str(n): return w
    except Exception: pass
    for c in w.query_tree().children:
        r = find(c)
        if r: return r
w = find(root)
print('window found:', bool(w))
proto = d.intern_atom('WM_PROTOCOLS'); dele = d.intern_atom('WM_DELETE_WINDOW')
ev = protocol.event.ClientMessage(window=w, client_type=proto, data=(32, [dele, X.CurrentTime, 0, 0, 0]))
w.send_event(ev); d.flush()
PY
sleep 4
if kill -0 $PID 2>/dev/null; then echo "RESULT: still running (close BROKEN)"; kill $PID; else echo "RESULT: exited (close WORKS)"; fi
