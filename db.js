const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'chapters.json');

function readDb() {
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify([]));
  }
  const raw = fs.readFileSync(dbPath, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    fs.writeFileSync(dbPath, JSON.stringify([]));
    return [];
  }
}

function writeDb(data) {
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
}

module.exports = {
  getAllChapters: () => readDb(),
  getChapterById: (id) => readDb().find(item => item.id === Number(id)) || null,
  insertChapter: (data) => {
    const chapters = readDb();
    const nextId = chapters.length > 0 ? Math.max(...chapters.map(c => c.id)) + 1 : 1;
    const chapter = { id: nextId, ...data };
    chapters.push(chapter);
    writeDb(chapters);
    return { lastInsertRowid: nextId };
  },
  updateChapter: (id, data) => {
    const chapters = readDb();
    const index = chapters.findIndex(c => c.id === Number(id));
    if (index === -1) throw new Error('Chapitre non trouvé');
    chapters[index] = { ...chapters[index], ...data, id: Number(id) };
    writeDb(chapters);
    return { changes: 1 };
  },
  deleteChapter: (id) => {
    const chapters = readDb();
    const index = chapters.findIndex(c => c.id === Number(id));
    if (index === -1) return { changes: 0 };
    chapters.splice(index, 1);
    writeDb(chapters);
    return { changes: 1 };
  }
};