#!/bin/sh
# usage: fresh.sh [ALLOW]  -> fresh demo database on port 3300
pkill -f scripts/demo.js; sleep 3; pkill -f postgres; sleep 2; cd /home/claude/uat; mv demo-data /tmp/old-demo-$(date +%s)-$$ 2>/dev/null
if [ "$1" = "ALLOW" ]; then (ALLOW_PRIVATE=1 TARGET_URL=https://example.com NO_OPEN=1 PORT=3300 nohup node scripts/demo.js > /tmp/demo.log 2>&1 &); else (TARGET_URL=https://example.com NO_OPEN=1 PORT=3300 nohup node scripts/demo.js > /tmp/demo.log 2>&1 &); fi
sleep 33; cp demo-admin-password.txt /tmp/testpw
