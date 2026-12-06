let EP;
(async()=>{EP=(await import('/home/claude/uat/node_modules/embedded-postgres/dist/index.js')).default;const pg=new EP({databaseDir:'/tmp/pgdata',user:'review',password:'review',port:5433,persistent:false,createPostgresUser:true});
await pg.initialise();await pg.start();await pg.createDatabase('review');console.log('PG READY');setInterval(()=>{},1e6)})().catch(e=>{console.error('PGFAIL',e);process.exit(1)});
