#!/bin/sh
# Runs every suite, each on a fresh database, and writes one summary line per suite.
cd /home/claude/tools
pgrep -f mailsink.js >/dev/null || (nohup node mailsink.js >/tmp/mailsink.log 2>&1 &)
pgrep -f aimock.js >/dev/null || (nohup node aimock.js >/tmp/aimock.log 2>&1 &)
pgrep -f demosite.js >/dev/null || (PORT=4000 nohup node demosite.js >/tmp/demosite.log 2>&1 &)
: > /tmp/runall.log
run() { mode=$1; s=$2
  case $mode in plain) ./fresh.sh >/dev/null 2>&1;; allow) ./fresh.sh ALLOW >/dev/null 2>&1;; site) ./fresh2.sh >/dev/null 2>&1;; none) ;; esac
  timeout 580 node $s.js > /tmp/$s.out 2>&1
  p=$(grep -c '^PASS' /tmp/$s.out); f=$(grep -c '^FAIL' /tmp/$s.out); a=$(grep -c 'ABORT' /tmp/$s.out)
  echo "$s pass=$p fail=$f abort=$a srverr=$(grep -ci 'unhandled\|TypeError\|ReferenceError' /tmp/demo.log)" >> /tmp/runall.log; }
for s in $LIST; do case $s in
  unit1) run none $s;; api1|api2|api5|api8|api9|ux5|ux7|ux8|ux12|ux13|ux14) run plain $s;;
  api3|api4|api6|api7|api11) run allow $s;; *) run site $s;; esac; done
echo DONE >> /tmp/runall.log
