#!/bin/bash
cd "$(dirname "$0")"
lsof -ti tcp:3000 | xargs kill 2>/dev/null
echo "Starting Crosspost…"
(sleep 1.5; open http://localhost:3000) &
exec node server.js
