const { DatabaseSync } = require('node:sqlite');

function connect(file = ':memory:') {
  const db = new DatabaseSync(file);
  return {
    execAsync: async sql => db.exec(sql),
    runAsync: async (sql, ...arguments_) => db.prepare(sql).run(...arguments_),
    getFirstAsync: async (sql, ...arguments_) => db.prepare(sql).get(...arguments_) ?? null,
    getAllAsync: async (sql, ...arguments_) => db.prepare(sql).all(...arguments_),
    async withTransactionAsync(work) {
      db.exec('BEGIN');
      try {
        await work();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}

module.exports = { connect };
