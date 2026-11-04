#!/bin/bash
cd "$(dirname "$0")"
# free port 3000 if a stale copy is still running
lsof -ti tcp:3000 | xargs kill 2>/dev/null
echo "Starting Crosspost…"
(sleep 1.5; open http://localhost:3000) &
exec node server.js
