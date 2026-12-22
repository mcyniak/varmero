// Lokalna baza zgodna z interfejsem Cloudflare D1 (prepare/bind/all/first/run/batch) – na node:sqlite.
// Używana w testach i na serwerze deweloperskim; produkcyjnie Worker dostaje prawdziwą bazę D1.
import { DatabaseSync } from 'node:sqlite';

export function utworzD1(plik = ':memory:') {
  const db = new DatabaseSync(plik);
  const zwykly = (o) => (o == null ? o : { ...o });
  function zapytanie(sql, parametry = []) {
    return {
      bind: (...p) => zapytanie(sql, p),
      all: async () => ({ results: db.prepare(sql).all(...parametry).map(zwykly), success: true, meta: {} }),
      first: async (kolumna) => { const r = zwykly(db.prepare(sql).get(...parametry)); return r == null ? null : (kolumna ? r[kolumna] : r); },
      run: async () => { const i = db.prepare(sql).run(...parametry); return { success: true, meta: { changes: Number(i.changes), last_row_id: Number(i.lastInsertRowid) } }; },
      _wykonajWTransakcji: () => { const i = db.prepare(sql).run(...parametry); return { success: true, meta: { changes: Number(i.changes) } }; }
    };
  }
  return {
    prepare: (sql) => zapytanie(sql),
    batch: async (lista) => {
      db.exec('BEGIN');
      try {
        const wyniki = lista.map((z) => z._wykonajWTransakcji());
        db.exec('COMMIT');
        return wyniki;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    exec: async (sql) => { db.exec(sql); return { count: 1 }; },
    zamknij: () => db.close()
  };
}
