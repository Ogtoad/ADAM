const { DatabaseSync } = require('node:sqlite');
const bookFile = require('../../books/librorum-file.cjs');

// A book as format 1 wrote it: a row per page.
function formatOne(file, pages) {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA application_id = ' + bookFile.APPLICATION_ID + `; PRAGMA user_version = 1;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE documents (name TEXT PRIMARY KEY, body TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE files (path TEXT PRIMARY KEY, bytes BLOB NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, page_id TEXT NOT NULL);
    CREATE TABLE page (id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapter(id), position INTEGER NOT NULL, blocks TEXT NOT NULL);
    CREATE INDEX page_by_chapter ON page(chapter_id, position);
    CREATE TABLE widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, page_id TEXT, position INTEGER NOT NULL, placement TEXT NOT NULL, definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT);
    CREATE INDEX widget_by_page ON widget(page_id);
    INSERT INTO book VALUES ('b', 'Old book', 7, 'c1', 'then', 'then');
    INSERT INTO chapter VALUES ('c1', 0, 'One', 'p2'), ('c2', 1, 'Two', 'p3');
    INSERT INTO widget VALUES ('w', 'widget', 'p2', 0, '{"kind":"page","pageId":"p2","column":1,"top":0}', NULL, 'null', NULL, NULL);`);
  const insert = raw.prepare('INSERT INTO page VALUES (?,?,?,?)');
  for (const [id, chapter, position, blocks] of pages) insert.run(id, chapter, position, blocks);
  raw.close();
}

module.exports = { formatOne };
