const { connectDatabase, db } = require('./index');

(async () => {
  const config = require('../config');
  if (config.production || config.mongodbUri) throw new Error('Demo reset is local only.');
  await connectDatabase();
  const count = await db.bugs.resetAndSeed();
  console.log(`[Seed CLI] Reset and seeded ${count} BugReplay reports.`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
