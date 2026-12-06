// Unit tests for the internal-address guard.
const g=require('/home/claude/uat/netguard');let p=0,f=0;const ok=(n,c)=>{c?p++:f++;console.log((c?'PASS ':'FAIL ')+n)};
const priv=['127.0.0.1','10.1.2.3','172.16.0.1','172.31.255.255','192.168.0.1','169.254.169.254','0.0.0.0','100.64.0.1','100.127.255.254','198.18.0.1','224.0.0.1','255.255.255.255','::1','::','[::1]','fd00::1','fc00::','fe80::1','febf::1','::ffff:127.0.0.1','::ffff:7f00:1','::ffff:a00:1','64:ff9b::7f00:1','ff02::1'];
const pub=['8.8.8.8','1.1.1.1','93.184.216.34','172.15.0.1','172.32.0.1','100.63.0.1','100.128.0.1','169.253.0.1','192.167.1.1','2606:4700:4700::1111','2001:4860:4860::8888','::ffff:8.8.8.8','::ffff:808:808'];
for(const x of priv)ok('private address refused: '+x,g.privateIp(x)===true);
for(const x of pub)ok('public address allowed: '+x,g.privateIp(x)===false);
for(const x of ['localhost','LOCALHOST','localhost.','app.localhost','printer.local','db.internal','postgres.railway.internal','nas.lan','intranet','[::1]','127.0.0.1'])ok('private name refused: '+x,g.privateName(x)===true);
for(const x of ['example.com','www.iana.org','www.iana.org','sub.domain.co.uk','localhost.example.com','internal.example.com'])ok('public name allowed: '+x,g.privateName(x)===false);
(async()=>{const L=a=>async()=>a.map(address=>({address}));
ok('name resolving to a public address is allowed',await g.publicHost('good.example.com',L(['93.184.216.34']))===true);
ok('name resolving to an internal address is refused',await g.publicHost('evil.example.com',L(['127.0.0.1']))===false);
ok('name with one internal answer among public ones is refused',await g.publicHost('mixed.example.com',L(['93.184.216.34','10.0.0.5']))===false);
ok('name resolving to the cloud metadata address is refused',await g.publicHost('meta.example.com',L(['169.254.169.254']))===false);
ok('name resolving to an internal IPv6 address is refused',await g.publicHost('v6.example.com',L(['fd00::5']))===false);
ok('a name that cannot be looked up is passed on (the request itself then fails)',await g.publicHost('nx.example.com',async()=>{throw new Error('ENOTFOUND')})===true);
console.log('\n==== unit: '+p+' passed, '+f+' failed ====')})();
