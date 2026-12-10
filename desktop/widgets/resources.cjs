// The book format migration calls this in its own transaction. Earlier books store one
// definition with each placement. Their placement ID is the original resource ID.
const resourceId = "coalesce(json_extract(extra, '$.widgetId'), id)";
const releaseUnused = `DELETE FROM widget_resource WHERE id=coalesce(json_extract(OLD.extra,'$.widgetId'),OLD.id)
  AND NOT EXISTS (SELECT 1 FROM widget WHERE kind='widget' AND ${resourceId}=widget_resource.id);`;
const schema = `
  CREATE TABLE IF NOT EXISTS widget_resource (
    id TEXT PRIMARY KEY, definition TEXT, settings TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS widget_by_resource ON widget (${resourceId}) WHERE kind='widget';
  CREATE VIEW IF NOT EXISTS placed_widget AS
    SELECT p.id, p.kind, p.chapter_id, p.position, p.placement,
      CASE WHEN r.id IS NULL THEN p.definition ELSE r.definition END AS definition,
      CASE WHEN r.id IS NULL THEN p.settings ELSE r.settings END AS settings,
      p.state, p.extra
    FROM widget p LEFT JOIN widget_resource r
      ON p.kind='widget' AND r.id=coalesce(json_extract(p.extra, '$.widgetId'), p.id);
  CREATE TRIGGER IF NOT EXISTS release_widget_resource AFTER DELETE ON widget WHEN OLD.kind='widget'
    BEGIN
      ${releaseUnused}
    END;
  CREATE TRIGGER IF NOT EXISTS release_changed_widget_resource AFTER UPDATE OF kind,extra ON widget
    WHEN OLD.kind='widget' AND (NEW.kind!='widget' OR
      coalesce(json_extract(OLD.extra,'$.widgetId'),OLD.id) != coalesce(json_extract(NEW.extra,'$.widgetId'),NEW.id))
    BEGIN
      ${releaseUnused}
    END;
`;

function migrateResources(db) {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='placed_widget' AND type='view'").get()) return;
  db.exec('SAVEPOINT migrate_widget_resources');
  try {
    // A book from before format 6 still has page_id where chapter_id is now.
    const chapters = db.prepare("SELECT 1 FROM pragma_table_info('widget') WHERE name='chapter_id'").get();
    db.exec(chapters ? schema : schema.replace('p.chapter_id', 'p.page_id'));
    const conflict = db.prepare(`SELECT ${resourceId} AS widget_id FROM widget WHERE kind='widget'
      GROUP BY widget_id HAVING count(DISTINCT json_array(definition,settings)) > 1 LIMIT 1`).get();
    if (conflict) throw Error('Conflicting definitions for widget ' + conflict.widget_id);
    db.exec(`INSERT INTO widget_resource SELECT ${resourceId}, definition, settings FROM widget WHERE kind='widget' GROUP BY ${resourceId};
      UPDATE widget SET definition=NULL,settings='null' WHERE kind='widget';`);
    db.exec('RELEASE migrate_widget_resources');
  } catch (error) {
    db.exec('ROLLBACK TO migrate_widget_resources; RELEASE migrate_widget_resources');
    throw error;
  }
}

// Both a canvas save and an import produce the same placement representation.
function storeDefinition(db, row) {
  if (row.kind !== 'widget') return row;
  const id = (row.extra && JSON.parse(row.extra)?.widgetId) || row.id;
  db.prepare(`INSERT INTO widget_resource (id,definition,settings) VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET definition=excluded.definition,settings=excluded.settings
    WHERE definition IS NOT excluded.definition OR settings IS NOT excluded.settings`).run(id, row.definition, row.settings);
  return { ...row, definition: null, settings: 'null' };
}

module.exports = { schema, migrateResources, storeDefinition };
