#!/bin/sh
# fresh demo database with a separate address per tested website switched on (main address spotfix.localhost:3300)
pkill -f scripts/demo.js; sleep 3; pkill -f postgres; sleep 2; cd /home/claude/uat; mv demo-data /tmp/old-demo-$(date +%s)-$$ 2>/dev/null
(APP_DOMAIN=spotfix.localhost:3300 SITE_HOSTS=1 ALLOW_PRIVATE=1 TARGET_URL=http://localhost:4000 NO_OPEN=1 PORT=3300 nohup node scripts/demo.js > /tmp/demo.log 2>&1 &)
sleep 33; cp demo-admin-password.txt /tmp/testpw
